const http = require('http');
const net = require('net');
const dns = require('dns');
const ipaddr = require('ipaddr.js');
const { WebSocket, WebSocketServer } = require('ws');

const isPublic = ip => ipaddr.process(ip).range() === 'unicast';

function safeLookup(host, opts, cb) {
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    if (!list.every(a => isPublic(a.address))) return cb(new Error('blocked'));
    if (opts.all) cb(null, list);
    else cb(null, list[0].address, list[0].family);
  });
}

const server = http.createServer((req, res) => res.end('ok'));
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => {});
  let url, protocols;
  try {
    const m = req.url.match(/^\/([^/?]+)(.*)$/);
    url = new URL(`wss://${m[1]}${m[2] || '/'}`);
    const host = url.hostname.replace(/[[\]]/g, '');
    if (net.isIP(host) && !isPublic(host)) throw new Error('blocked');
    const p = req.headers['sec-websocket-protocol'];
    protocols = p ? p.split(',').map(s => s.trim()) : [];
  } catch {
    return socket.destroy();
  }

  wss.handleUpgrade(req, socket, head, client => {
    let upstream;
    try {
      upstream = new WebSocket(url, protocols, { lookup: safeLookup });
    } catch {
      return client.terminate();
    }
    const queue = [];

    const pipe = (from, to, data, isBinary) => {
      to.send(data, { binary: isBinary }, () => {
        if (to.bufferedAmount < 1e6) from.resume();
      });
      if (to.bufferedAmount >= 1e6) from.pause();
    };

    client.on('message', (d, b) => {
      if (upstream.readyState === WebSocket.OPEN) pipe(client, upstream, d, b);
      else queue.push([d, b]);
    });
    upstream.on('open', () => {
      queue.splice(0).forEach(([d, b]) => pipe(client, upstream, d, b));
    });
    upstream.on('message', (d, b) => pipe(upstream, client, d, b));

    client.on('close', () => upstream.close());
    upstream.on('close', () => client.close());
    client.on('error', () => upstream.terminate());
    upstream.on('error', () => client.terminate());
  });
});

server.listen(process.env.PORT || 8080, '0.0.0.0');
