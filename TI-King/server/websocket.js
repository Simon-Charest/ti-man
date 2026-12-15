// ********************************************************
// TI-King: a small WebSocket server (RFC 6455), no libraries
// ********************************************************
//
// Enough of the protocol for TI-King: text messages (fragmented or not),
// ping/pong and close. Browsers always mask what they send; the server never
// masks. Binary messages are ignored.

"use strict";

const crypto = require("crypto");
const { EventEmitter } = require("events");

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_BACKLOG = 1 << 20; // A client this far behind is dropped.

class WebSocketConnection extends EventEmitter {
  constructor(socket, maxPayload) {
    super();
    this.socket = socket;
    this.maxPayload = maxPayload;
    this.buffer = Buffer.alloc(0);
    this.fragments = null;
    this.fragmentOpcode = 0;
    this.fragmentSize = 0;
    this.open = true;
    this.closed = false;
    this.alive = true;
    socket.setNoDelay(true);
    socket.on("data", (chunk) => this.receive(chunk));
    socket.on("close", () => this.finish());
    socket.on("error", () => this.finish());
  }

  receive(chunk) {
    if (!this.open) return;
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    while (this.open) {
      const frame = this.parseFrame();
      if (!frame) break;
      this.handleFrame(frame);
    }
  }

  parseFrame() {
    const b = this.buffer;
    if (b.length < 2) return null;
    const fin = (b[0] & 0x80) !== 0;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    if (b[0] & 0x70 || !masked) {
      this.close(1002, "protocol error");
      return null;
    }
    let length = b[1] & 0x7f;
    let offset = 2;
    if (length === 126) {
      if (b.length < 4) return null;
      length = b.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (b.length < 10) return null;
      if (b.readUInt32BE(2) !== 0) {
        this.close(1009, "message too big");
        return null;
      }
      length = b.readUInt32BE(6);
      offset = 10;
    }
    if (length > this.maxPayload) {
      this.close(1009, "message too big");
      return null;
    }
    if (b.length < offset + 4 + length) return null;
    const mask = b.subarray(offset, offset + 4);
    const start = offset + 4;
    const payload = Buffer.allocUnsafe(length);
    for (let i = 0; i < length; i++) payload[i] = b[start + i] ^ mask[i & 3];
    this.buffer = b.subarray(start + length);
    return { fin, opcode, payload };
  }

  handleFrame({ fin, opcode, payload }) {
    if (opcode >= 0x8) {
      if (!fin || payload.length > 125) return this.close(1002, "protocol error");
      if (opcode === 0x8) return this.close(1000);
      if (opcode === 0x9) return this.sendFrame(0xA, payload);
      if (opcode === 0xA) {
        this.alive = true;
        return;
      }
      return this.close(1002, "protocol error");
    }
    if (opcode === 0x1 || opcode === 0x2) {
      if (this.fragments) return this.close(1002, "protocol error");
      if (fin) return this.deliver(opcode, payload);
      this.fragments = [payload];
      this.fragmentOpcode = opcode;
      this.fragmentSize = payload.length;
      return;
    }
    if (opcode !== 0x0 || !this.fragments) return this.close(1002, "protocol error");
    this.fragmentSize += payload.length;
    if (this.fragmentSize > this.maxPayload) return this.close(1009, "message too big");
    this.fragments.push(payload);
    if (!fin) return;
    const data = Buffer.concat(this.fragments);
    const op = this.fragmentOpcode;
    this.fragments = null;
    this.deliver(op, data);
  }

  deliver(opcode, data) {
    if (opcode === 0x1) this.emit("message", data.toString("utf8"));
  }

  sendFrame(opcode, payload) {
    if (!this.open || this.socket.destroyed) return;
    if (this.socket.writableLength > MAX_BACKLOG) {
      this.terminate();
      return;
    }
    const length = payload.length;
    let header;
    if (length < 126) {
      header = Buffer.from([0x80 | opcode, length]);
    } else if (length < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(length, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeUInt32BE(0, 2);
      header.writeUInt32BE(length, 6);
    }
    this.socket.write(Buffer.concat([header, payload]));
  }

  send(text) {
    this.sendFrame(0x1, Buffer.from(text, "utf8"));
  }

  ping() {
    this.alive = false;
    this.sendFrame(0x9, Buffer.alloc(0));
  }

  close(code = 1000, reason = "") {
    if (!this.open) return;
    const text = Buffer.from(reason, "utf8");
    const payload = Buffer.alloc(2 + text.length);
    payload.writeUInt16BE(code, 0);
    text.copy(payload, 2);
    this.sendFrame(0x8, payload);
    this.open = false;
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 1000).unref();
    this.finish();
  }

  terminate() {
    this.open = false;
    this.socket.destroy();
    this.finish();
  }

  finish() {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    this.emit("close");
  }
}

// Answers an HTTP upgrade request; returns the connection, or null if refused.
function acceptWebSocket(req, socket, head, maxPayload) {
  const key = req.headers["sec-websocket-key"];
  const upgrade = String(req.headers.upgrade || "").toLowerCase();
  if (req.method !== "GET" || upgrade !== "websocket" || !key ||
      req.headers["sec-websocket-version"] !== "13") {
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    return null;
  }
  const accept = crypto.createHash("sha1").update(key + GUID).digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\r\n" +
    "Upgrade: websocket\r\nConnection: Upgrade\r\n" +
    "Sec-WebSocket-Accept: " + accept + "\r\n\r\n");
  const ws = new WebSocketConnection(socket, maxPayload);
  // Bytes that arrived with the request wait until the caller has listeners.
  if (head && head.length) process.nextTick(() => ws.receive(head));
  return ws;
}

module.exports = { acceptWebSocket };
