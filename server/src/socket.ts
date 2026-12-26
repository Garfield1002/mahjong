/** All the game asks of a connection: a WebSocket, a WebRTC channel, or the host's own tab. */
export interface Socket {
  send(data: string): void;
  close(): void;
}
