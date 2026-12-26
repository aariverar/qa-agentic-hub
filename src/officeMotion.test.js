import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { agents } from './agents.js';
import { conferenceSeats, cycleDuration, makeDeskTransition, makeMeetingTransition, makeRoute, makeVisibilityRoute, makeVisibilityTransition, sampleAgentMotion, sampleMeetingTransition, sampleRoute, sampleVisibilityTransition } from './officeMotion.js';

function assertConferenceDoor(route) {
  for (let index = 1; index < route.length; index += 1) {
    const [x1, z1] = route[index - 1];
    const [x2, z2] = route[index];
    if ((z1 - 8.35) * (z2 - 8.35) < 0) {
      const x = x1 + (x2 - x1) * (8.35 - z1) / (z2 - z1);
      if (Math.abs(x) < 5.2) assert.ok(Math.abs(x) <= 1.1, `Cruza la pared de conferencias en x=${x}`);
    }
  }
}

test('cada agente sale de su puesto, visita el destino y vuelve', () => {
  for (const agent of agents) {
    for (const destination of ['games', 'lounge']) {
      const route = makeRoute(agent, destination);
      const duration = cycleDuration(route);
      const start = sampleRoute(route, 0);
      const outward = sampleRoute(route, 121);
      const atDestination = sampleRoute(route, duration / 2 + 60);
      const returning = sampleRoute(route, duration - 0.01);
      const nextCycle = sampleRoute(route, duration);

      assert.deepEqual([start.x, start.z], route[0], agent.id);
      assert.equal(start.standing, false);
      assert.equal(sampleRoute(route, 119).standing, false);
      assert.equal(outward.moving, true);
      assert.deepEqual([atDestination.x, atDestination.z], route.at(-1), agent.id);
      assert.deepEqual(route.slice(-2), [
        [destination === 'games' ? -8.15 : 8.15, 7.8],
        [destination === 'games' ? -8.15 : 8.15, 9.3],
      ]);
      assert.equal(atDestination.standing, true);
      assert.equal(atDestination.moving, false);
      assert.ok(Math.hypot(returning.x - start.x, returning.z - start.z) < 0.05);
      assert.deepEqual([nextCycle.x, nextCycle.z], route[0]);
    }
    assert.ok(
      Math.abs(cycleDuration(makeRoute(agent, 'games')) - cycleDuration(makeRoute(agent, 'lounge'))) < 1e-9,
    );
  }
});

test('el Quality Manager permanece sentado en su puesto', () => {
  const manager = agents.find((agent) => agent.id === 'manager');
  const games = makeRoute(manager, 'games');
  const lounge = makeRoute(manager, 'lounge');
  for (const time of [0, 120, 300, 1000]) {
    const motion = sampleAgentMotion(manager, 0, time, games, lounge);
    assert.deepEqual([motion.x, motion.z], games[0]);
    assert.equal(motion.standing, false);
    assert.equal(motion.moving, false);
  }
});

test('un agente conectado permanece sentado y vuelve a pasear al desconectarse', () => {
  const analyst = agents.find((agent) => agent.id === 'analyst');
  const games = makeRoute(analyst, 'games');
  const lounge = makeRoute(analyst, 'lounge');
  for (const time of [0, 110, 150, 300, 1000]) {
    const motion = sampleAgentMotion(analyst, 1, time, games, lounge, true);
    assert.deepEqual([motion.x, motion.z], games[0]);
    assert.equal(motion.standing, false);
    assert.equal(motion.moving, false);
  }
  assert.equal(sampleAgentMotion(analyst, 1, 110, games, lounge, false).moving, true);
});

test('la salida y el regreso terminan en sus destinos y pueden invertirse sin saltos', () => {
  for (const agent of agents.slice(1)) {
    const route = makeVisibilityRoute(agent);
    const departure = makeVisibilityTransition(route, route[0], false);
    const start = sampleVisibilityTransition(departure, 0);
    const middle = sampleVisibilityTransition(departure, 1);
    const end = sampleVisibilityTransition(departure, 100);
    assert.deepEqual([start.x, start.z], route[0]);
    assert.deepEqual([end.x, end.z], route.at(-1));
    assert.equal(end.done, true);

    const reversed = makeVisibilityTransition(route, [middle.x, middle.z], true);
    const reverseStart = sampleVisibilityTransition(reversed, 0);
    const reverseEnd = sampleVisibilityTransition(reversed, 100);
    assert.deepEqual([reverseStart.x, reverseStart.z], [middle.x, middle.z]);
    assert.deepEqual([reverseEnd.x, reverseEnd.z], route[0]);
    assert.equal(reverseEnd.done, true);

    const entrance = makeVisibilityTransition(route, route.at(-1), true);
    const entranceEnd = sampleVisibilityTransition(entrance, 100);
    assert.deepEqual([entranceEnd.x, entranceEnd.z], route[0]);
  }
});

test('los agentes salen por la puerta al ocultarse desde las salas compartidas', () => {
  const route = makeVisibilityRoute(agents[1]);
  for (const x of [-8.15, 8.15]) {
    const transition = makeVisibilityTransition(route, [x, 9.3], false);
    assert.deepEqual(transition.slice(0, 2), [[x, 9.3], [x, 7.8]]);
    assert.deepEqual(transition.at(-1), route.at(-1));
  }
});

test('cada agente llega a un asiento de conferencias y regresa a su puesto', () => {
  const seats = new Set();
  for (const [index, agent] of agents.entries()) {
    const start = makeRoute(agent, 'games')[0];
    const seat = conferenceSeats[index];
    const route = makeMeetingTransition(agent, index, start);
    seats.add(`${seat.x},${seat.z}`);
    assert.deepEqual(route[0], start);
    assert.deepEqual(route.at(-1), [seat.x, seat.z]);
    assertConferenceDoor(route);
    const arrival = sampleMeetingTransition(route, 100);
    assert.deepEqual([arrival.x, arrival.z], [seat.x, seat.z]);
    assert.equal(arrival.done, true);

    const back = makeDeskTransition(agent, [seat.x, seat.z]);
    assertConferenceDoor(back);
    assert.deepEqual(back.at(-1), start);
    const returned = sampleMeetingTransition(back, 100);
    assert.deepEqual([returned.x, returned.z], start);
    assert.equal(returned.done, true);
  }
  assert.equal(seats.size, agents.length);
});

test('la reunión puede interrumpirse y retomarse sin saltos ni cruzar paredes', () => {
  for (const [index, agent] of agents.entries()) {
    const route = makeMeetingTransition(agent, index, makeRoute(agent, 'games')[0]);
    for (const time of [2, 6, 9, 12]) {
      const moving = sampleMeetingTransition(route, time);
      const back = makeDeskTransition(agent, [moving.x, moving.z]);
      assert.deepEqual(back[0], [moving.x, moving.z]);
      assertConferenceDoor(back);
      const halfway = sampleMeetingTransition(back, 1);
      const again = makeMeetingTransition(agent, index, [halfway.x, halfway.z]);
      assert.deepEqual(again[0], [halfway.x, halfway.z]);
      assertConferenceDoor(again);
      assert.deepEqual(again.at(-1), [conferenceSeats[index].x, conferenceSeats[index].z]);
    }
  }
});

test('la entrada y la salida usan la puerta exterior también desde conferencias', () => {
  for (const [index, agent] of agents.entries()) {
    const route = makeVisibilityRoute(agent);
    assert.deepEqual(route.at(-1), [13.1, 5.3]);
    const seat = conferenceSeats[index];
    const exit = makeVisibilityTransition(route, [seat.x, seat.z], false);
    assertConferenceDoor(exit);
    assert.deepEqual(exit.at(-1), [13.1, 5.3]);
    const entry = makeVisibilityTransition(route, [13.1, 5.3], true);
    assert.deepEqual(entry.at(-1), route[0]);
  }
});

test('los paseos de los compañeros comienzan de forma escalonada', () => {
  const departures = agents.slice(1).map((agent, offset) => {
    const games = makeRoute(agent, 'games');
    const lounge = makeRoute(agent, 'lounge');
    let time = 0;
    while (!sampleAgentMotion(agent, offset + 1, time, games, lounge).moving && time < 120) {
      time += 1;
    }
    return time;
  });
  assert.ok(departures.every((time) => time >= 40));
  assert.equal(new Set(departures).size, departures.length);
});
