const DESK_TIME = 120;
const BREAK_TIME = 12;
const WALK_SPEED = 1.7;
const TRANSITION_SPEED = 4;
const MEETING_SPEED = 2.3;

export const conferenceSeats = [
  ...[-2, -0.65, 0.65, 2].map((x) => ({ x, z: 10.3, angle: 0 })),
  ...[-2, -0.65, 0.65, 2].map((x) => ({ x, z: 13.2, angle: Math.PI })),
];

export function makeRoute(agent, destination) {
  const [x, , z] = agent.position;
  const start = [x, z - 0.354];
  let exit;

  if (agent.id === 'manager') {
    exit = [[x, z - 1], [-1.6, z - 1], [-1.6, -2.55], [0, -2.55], [0, -1.9]];
  } else if (['analyst', 'designer', 'executor', 'defect'].includes(agent.id)) {
    const doorX = x < 0 ? -7.2 : 7.2;
    exit = [[x, z - 1], [doorX, z - 1], [doorX, -2.2], [0, -2.2]];
  } else {
    const side = Math.sign(x);
    exit = [
      [x, z - 1], [x - side * 1.4, z - 1], [x - side * 1.4, 1],
      [x, 1], [x, 1.85], [side * 3.3, 1.85], [side * 3.3, 1.2], [0, 1.2],
    ];
  }

  const side = destination === 'lounge' ? 1 : -1;
  return [
    start, ...exit, [0, 1.2], [side * 0.65, 1.2], [side * 0.65, 7.8],
    [side * 8.15, 7.8], [side * 8.15, 9.3],
  ];
}

function routeDuration(route) {
  return route.slice(1).reduce((total, point, index) => {
    const previous = route[index];
    return total + Math.hypot(point[0] - previous[0], point[1] - previous[1]) / WALK_SPEED;
  }, 0);
}

function pointOnRoute(route, time) {
  for (let index = 1; index < route.length; index += 1) {
    const start = route[index - 1];
    const end = route[index];
    const dx = end[0] - start[0];
    const dz = end[1] - start[1];
    const duration = Math.hypot(dx, dz) / WALK_SPEED;
    if (duration > 0 && time <= duration) {
      const progress = time / duration;
      return { x: start[0] + dx * progress, z: start[1] + dz * progress, angle: Math.atan2(dx, dz) };
    }
    time -= duration;
  }
  const [x, z] = route[route.length - 1];
  return { x, z, angle: 0 };
}

export function makeVisibilityRoute(agent) {
  const route = makeRoute(agent, 'games');
  const hallway = route.findIndex(([x, z]) => x === 0 && z === 1.2);
  return [...route.slice(0, hallway + 1), [0, 5.3], [13.1, 5.3]];
}

function leaveSharedRoom(position) {
  const [x, z] = position;
  if (z <= 8.35) return [position];
  if (Math.abs(x) > 5.2) {
    const doorX = Math.sign(x) * 8.15;
    return x === doorX ? [position, [doorX, 7.8]] : [position, [doorX, z], [doorX, 7.8]];
  }
  if (z >= 12.75) {
    const side = x < 0 ? -1 : 1;
    return [position, [x, 14.05], [side * 3.6, 14.05], [side * 3.6, 9.3], [0, 9.3], [0, 7.8]];
  }
  return [position, [x, 9.3], [0, 9.3], [0, 7.8]];
}

function nearestRoutePoint(route, position) {
  let closestDistance = Infinity;
  let closestIndex = 0;
  let closest = route[0];
  for (let index = 0; index < route.length - 1; index += 1) {
    const [x, z] = route[index];
    const dx = route[index + 1][0] - x;
    const dz = route[index + 1][1] - z;
    const lengthSquared = dx * dx + dz * dz;
    const progress = lengthSquared ? Math.max(0, Math.min(1,
      ((position[0] - x) * dx + (position[1] - z) * dz) / lengthSquared)) : 0;
    const point = [x + progress * dx, z + progress * dz];
    const distance = Math.hypot(position[0] - point[0], position[1] - point[1]);
    if (distance < closestDistance) {
      closestDistance = distance;
      closestIndex = index;
      closest = point;
    }
  }
  return { closest, closestIndex };
}

export function makeVisibilityTransition(route, position, showing) {
  const approach = leaveSharedRoom(position);
  const { closest, closestIndex } = nearestRoutePoint(route, approach[approach.length - 1]);
  const remaining = showing
    ? route.slice(0, closestIndex + 1).reverse()
    : route.slice(closestIndex + 1);
  return [...approach, closest, ...remaining];
}

function routeToLobby(agent, position) {
  const approach = leaveSharedRoom(position);
  const [x, z] = approach[approach.length - 1];
  if (x > 11.23) return [...approach, [10.6, 5.3], [0, 5.3], [0, 7.8]];
  if (z >= 1.2) return [...approach, [x, 7.8], [0, 7.8]];
  const route = makeRoute(agent, 'games');
  const hallway = route.findIndex(([routeX, routeZ]) => routeX === 0 && routeZ === 1.2);
  const deskRoute = route.slice(0, hallway + 1);
  const { closest, closestIndex } = nearestRoutePoint(deskRoute, [x, z]);
  return [...approach, closest, ...deskRoute.slice(closestIndex + 1), [0, 7.8]];
}

export function makeMeetingTransition(agent, index, position) {
  const seat = conferenceSeats[index];
  const route = [...routeToLobby(agent, position), [0, 9.3]];
  if (seat.z > 12) {
    const side = seat.x < 0 ? -1 : 1;
    route.push([side * 3.6, 9.3], [side * 3.6, 14.05], [seat.x, 14.05]);
  } else {
    route.push([seat.x, 9.3]);
  }
  return [...route, [seat.x, seat.z]];
}

export function makeDeskTransition(agent, position) {
  const route = makeRoute(agent, 'games');
  const hallway = route.findIndex(([x, z]) => x === 0 && z === 1.2);
  const deskRoute = route.slice(0, hallway + 1);
  if (position[1] < 1.2) {
    const { closest, closestIndex } = nearestRoutePoint(deskRoute, position);
    return [position, closest, ...deskRoute.slice(0, closestIndex + 1).reverse()];
  }
  return [...routeToLobby(agent, position), [0, 1.2], ...deskRoute.slice(0, -1).reverse()];
}

function sampleTransition(route, elapsed, speed) {
  const duration = routeDuration(route) * WALK_SPEED / speed;
  if (elapsed >= duration) {
    const [x, z] = route[route.length - 1];
    return { x, z, angle: 0, standing: true, moving: false, done: true };
  }
  return {
    ...pointOnRoute(route, elapsed * speed / WALK_SPEED),
    standing: true,
    moving: true,
    done: false,
  };
}

export function sampleVisibilityTransition(route, elapsed) {
  return sampleTransition(route, elapsed, TRANSITION_SPEED);
}

export function sampleMeetingTransition(route, elapsed) {
  return sampleTransition(route, elapsed, MEETING_SPEED);
}

export function sampleRoute(route, elapsed) {
  const travelTime = routeDuration(route);
  const cycleTime = DESK_TIME + travelTime * 2 + BREAK_TIME;
  const time = ((elapsed % cycleTime) + cycleTime) % cycleTime;
  if (time < DESK_TIME) {
    const [x, z] = route[0];
    return { x, z, angle: 0, standing: false, moving: false };
  }
  if (time < DESK_TIME + travelTime) {
    return { ...pointOnRoute(route, time - DESK_TIME), standing: true, moving: true };
  }
  if (time < DESK_TIME + travelTime + BREAK_TIME) {
    const [x, z] = route[route.length - 1];
    return { x, z, angle: 0, standing: true, moving: false };
  }
  return {
    ...pointOnRoute([...route].reverse(), time - DESK_TIME - travelTime - BREAK_TIME),
    standing: true,
    moving: true,
  };
}

export function cycleDuration(route) {
  return DESK_TIME + routeDuration(route) * 2 + BREAK_TIME;
}

export function sampleAgentMotion(agent, index, elapsed, gamesRoute, loungeRoute, stayAtDesk = false) {
  if (agent.id === 'manager' || stayAtDesk) return sampleRoute(gamesRoute, 0);
  const duration = cycleDuration(gamesRoute);
  const time = elapsed + index * 13;
  const cycle = Math.floor(time / duration);
  const route = (cycle + index) % 2 === 0 ? gamesRoute : loungeRoute;
  return sampleRoute(route, time % duration);
}
