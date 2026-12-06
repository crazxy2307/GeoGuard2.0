const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Server } = require('socket.io');
const { io: client } = require('socket.io-client');
const { setupSockets } = require('../src/sockets');
const { emitIncident } = require('../src/sockets/incidentEvents');

test('regional sockets filter hints, preserve legacy events and resubscribe after reconnect', async () => {
  const server = http.createServer((_, response) => response.end());
  const io = setupSockets(new Server(server));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const clients = [];
  const connect = async () => {
    const socket = client(url, { autoConnect: false, transports: ['websocket'], reconnection: false });
    clients.push(socket);
    socket.on('test:barrier', acknowledge => acknowledge());
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('connect_error', reject); socket.connect(); });
    return socket;
  };
  const barrier = () => Promise.all([...io.of('/').sockets.values()].map(socket => socket.timeout(2000).emitWithAck('test:barrier')));
  try {
    const nearby = await connect(), distant = await connect(), legacy = await connect();
    const received = { nearby: [], distant: [], legacy: [], unwanted: [] };
    nearby.on('regional_incidents_changed', hint => received.nearby.push(hint));
    nearby.on('new_incident', event => received.unwanted.push(event));
    distant.on('regional_incidents_changed', hint => received.distant.push(hint));
    legacy.on('new_incident', event => received.legacy.push(event));
    assert.deepEqual(await nearby.timeout(2000).emitWithAck('join_area', { lat: 0, lng: 0, radius: 10, syncHints: true }), { subscribed: true });
    await distant.timeout(2000).emitWithAck('join_area', { lat: 20, lng: 20, radius: 10, syncHints: true });
    const point = { type: 'Point', coordinates: [.001, .001] };
    await emitIncident(io, 'new_incident', { id: 'test-one', title: 'Public test report', location: point });
    await barrier();
    assert.deepEqual(received.nearby, [{ id: 'test-one' }]);
    assert.deepEqual(received.distant, []); assert.deepEqual(received.unwanted, []);
    assert.equal(received.legacy.length, 1);
    nearby.disconnect();
    await new Promise((resolve, reject) => { nearby.once('connect', resolve); nearby.once('connect_error', reject); nearby.connect(); });
    await nearby.timeout(2000).emitWithAck('join_area', { lat: 0, lng: 0, radius: 10, syncHints: true });
    await emitIncident(io, 'update_incident', { id: 'test-two', deleted: true }, point);
    await barrier();
    assert.deepEqual(received.nearby, [{ id: 'test-one' }, { id: 'test-two' }]);
    await nearby.timeout(2000).emitWithAck('join_area', { lat: 20, lng: 20, radius: 10, syncHints: true });
    await emitIncident(io, 'update_incident', { id: 'test-three' }, point); await barrier();
    assert.equal(received.nearby.length, 2);
  } finally {
    clients.forEach(socket => socket.disconnect());
    await new Promise(resolve => io.close(resolve));
  }
});
