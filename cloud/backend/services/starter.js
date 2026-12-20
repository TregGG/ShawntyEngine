const fs = require('fs');
const path = require('path');
const db = require('../db');
const { uploadsDir } = require('../config');
const { getRetroSfxBuffers } = require('../lib/audio');

const LEGACY_DIR = path.join(__dirname, '..', 'templates', 'starter');
const PACKS_DIR = path.join(__dirname, '..', 'templates', 'packs');
const VALID_TEMPLATES = new Set(['platformer', 'car', 'topdown', 'space', 'blank']);

function normalizeTemplate(template) {
  return VALID_TEMPLATES.has(template) ? template : 'platformer';
}

// Sprite pack manifests (exact dimensions matching templates/packs/<genre>/textures/*)
const SPRITE_PACKS = {
  platformer: [
    { name: 'hero_runner', fw: 32, fh: 32, frames: 4, duration: 0.14 },
    { name: 'grass_tile', fw: 32, fh: 32, frames: 1, duration: 1.0 },
    { name: 'moving_plat', fw: 48, fh: 16, frames: 1, duration: 1.0 },
    { name: 'gold_coin', fw: 24, fh: 24, frames: 4, duration: 0.14 },
    { name: 'bounce_pad', fw: 32, fh: 16, frames: 2, duration: 0.28 },
    { name: 'hazard_spike', fw: 32, fh: 16, frames: 1, duration: 1.0 },
    { name: 'energy_bolt', fw: 16, fh: 16, frames: 2, duration: 0.1 },
    { name: 'goal_flag', fw: 32, fh: 40, frames: 2, duration: 0.25 },
  ],
  car: [
    { name: 'race_car', fw: 32, fh: 48, frames: 1, duration: 1.0 },
    { name: 'asphalt_tile', fw: 64, fh: 64, frames: 1, duration: 1.0 },
    { name: 'track_barrier', fw: 32, fh: 32, frames: 1, duration: 1.0 },
    { name: 'finish_line', fw: 64, fh: 16, frames: 1, duration: 1.0 },
    { name: 'boost_pad', fw: 32, fh: 48, frames: 2, duration: 0.16 },
    { name: 'traffic_cone', fw: 24, fh: 24, frames: 1, duration: 1.0 },
  ],
  topdown: [
    { name: 'cyber_trooper', fw: 32, fh: 32, frames: 2, duration: 0.32 },
    { name: 'arena_floor', fw: 64, fh: 64, frames: 1, duration: 1.0 },
    { name: 'arena_wall', fw: 32, fh: 32, frames: 1, duration: 1.0 },
    { name: 'crate_cover', fw: 32, fh: 32, frames: 1, duration: 1.0 },
    { name: 'plasma_orb', fw: 16, fh: 16, frames: 2, duration: 0.1 },
    { name: 'drone_bot', fw: 32, fh: 32, frames: 2, duration: 0.22 },
    { name: 'medkit', fw: 24, fh: 24, frames: 2, duration: 0.35 },
  ],
  space: [
    { name: 'starfighter', fw: 36, fh: 36, frames: 2, duration: 0.1 },
    { name: 'space_backdrop', fw: 64, fh: 64, frames: 1, duration: 1.0 },
    { name: 'asteroid', fw: 48, fh: 48, frames: 1, duration: 1.0 },
    { name: 'laser_bolt', fw: 12, fh: 24, frames: 1, duration: 1.0 },
    { name: 'power_crystal', fw: 24, fh: 24, frames: 4, duration: 0.18 },
    { name: 'station_wall', fw: 32, fh: 32, frames: 1, duration: 1.0 },
  ],
};

function buildSpritesheetText(spec) {
  const lines = [`texture:${spec.name}`];
  for (let i = 0; i < spec.frames; i++) {
    lines.push(`${i}: x=${i * spec.fw} y=0 w=${spec.fw} h=${spec.fh}`);
  }
  return `${lines.join('\n')}\n`;
}

function buildAnimationText(spec) {
  const lines = ['clip:idle'];
  for (let i = 0; i < spec.frames; i++) {
    lines.push(`${i}: frame=${i} duration=${spec.duration}`);
  }
  return `${lines.join('\n')}\n`;
}

function buildObjectText(spec) {
  return `spritesheet:${spec.name}\nanimations:${spec.name}\n`;
}

function makeAnim(objectId, speed = 1) {
  return { objectId, defaultClip: 'idle', loop: true, speed };
}

function makeSolidTile(editorId, name, pos, size, objectId, category = 'Environment', layer = 'Background') {
  return {
    editorId,
    name,
    category,
    components: {
      transform: { position: pos, size, rotation: 0 },
      sprite: { objectId, frameIndex: 0, layer },
      collider: { autoBounds: true, isTrigger: false },
      rigidbody: { bodyType: 'Static' },
    },
  };
}

function makeBackdrop(editorId, name, pos, size, objectId) {
  return {
    editorId,
    name,
    category: 'Environment',
    components: {
      transform: { position: pos, size, rotation: 0 },
      sprite: { objectId, frameIndex: 0, layer: 'Background' },
    },
  };
}

// ============================================================
// SCENES PER GENRE
// ============================================================

function platformerScene() {
  const makeCoin = (id, pos) => ({
    editorId: id,
    name: 'Gold Coin',
    category: 'Environment',
    components: {
      transform: { position: pos, size: [0.65, 0.65], rotation: 0 },
      sprite: { objectId: 'gold_coin', frameIndex: 0, layer: 'Foreground' },
      animator: makeAnim('gold_coin', 1.0),
      collider: { autoBounds: true, isTrigger: true },
      script: { path: 'scripts/coin.py', class: 'Coin', properties: { value: 10, respawn_time: 6.0 } },
    },
  });

  const makeBounce = (id, pos, force = 22.0) => ({
    editorId: id,
    name: 'Bounce Pad',
    category: 'Ground',
    components: {
      transform: { position: pos, size: [1.4, 0.55], rotation: 0 },
      sprite: { objectId: 'bounce_pad', frameIndex: 0, layer: 'Foreground' },
      animator: makeAnim('bounce_pad', 1.0),
      collider: { autoBounds: true, isTrigger: true },
      effector: { enabled: true, mode: 'bounce', direction: [0, 1], strength: force, preservePerpendicular: true },
    },
  });

  return JSON.stringify({
    camera: {
      position: [0, 1],
      scale: 1.15,
      followPlayer: true,
      smoothness: 8,
      followOffset: [0, 0.8],
      deadzone: [1.0, 0.6],
      lookAhead: 0.18,
      useBounds: true,
      boundsMin: [-14, -5.5],
      boundsMax: [14, 11],
    },
    settings: { playerPrefab: 'player', spawnPosition: [-4.5, -1.2] },
    entities: [
      // Index 0 & 1 intentionally stay Floor (top y=-2.5) + Moving Platform (compat with server & API tests)
      {
        editorId: 'floor',
        name: 'Floor',
        category: 'Ground',
        components: {
          transform: { position: [-12, -3.5], size: [1, 1], rotation: 0 },
          tilemap: {
            enabled: true,
            objectId: 'grass_tile',
            layer: 'Background',
            tileSize: 1.0,
            width: 24,
            height: 1,
            tiles: new Array(24).fill(0),
            generateColliders: true,
            physicsLayer: 1,
            layerMask: 0xFFFFFFFF,
            sortOrder: -6,
          },
        },
      },
      {
        editorId: 'platform',
        name: 'Moving Platform',
        category: 'Ground',
        components: {
          transform: { position: [0, 0], size: [3, 0.6], rotation: 0 },
          sprite: { objectId: 'moving_plat', frameIndex: 0, layer: 'Background' },
          collider: { autoBounds: true, isTrigger: false },
          rigidbody: { bodyType: 'Static' },
          mover: { enabled: true, mode: 'pingpong', offset: [4.0, 0.0], speed: 1.0, phase: 0.0, spinSpeed: 0.0, carryBodies: true },
          script: { path: 'scripts/mover.py', class: 'Mover', properties: {} },
        },
      },
      // Crisp auto-merged Tilemap ledges (x = -8 column stays clear for Physics API tests)
      {
        editorId: 'ledge_left',
        name: 'Left Ledge',
        category: 'Ground',
        components: {
          transform: { position: [-7.0, -0.8], size: [1, 1], rotation: 0 },
          tilemap: {
            enabled: true, objectId: 'grass_tile', layer: 'Background', tileSize: 1.0,
            width: 3, height: 1, tiles: [0, 0, 0],
            generateColliders: true, physicsLayer: 1, layerMask: 0xFFFFFFFF, sortOrder: -5,
          },
        },
      },
      {
        editorId: 'ledge_right',
        name: 'Right Ledge',
        category: 'Ground',
        components: {
          transform: { position: [6.0, 0.8], size: [1, 1], rotation: 0 },
          tilemap: {
            enabled: true, objectId: 'grass_tile', layer: 'Background', tileSize: 1.0,
            width: 5, height: 1, tiles: [0, 0, 0, 0, 0],
            generateColliders: true, physicsLayer: 1, layerMask: 0xFFFFFFFF, sortOrder: -5,
          },
        },
      },
      {
        editorId: 'ledge_summit',
        name: 'Summit Ledge',
        category: 'Ground',
        components: {
          transform: { position: [-1.0, 3.7], size: [1, 1], rotation: 0 },
          tilemap: {
            enabled: true, objectId: 'grass_tile', layer: 'Background', tileSize: 1.0,
            width: 6, height: 1, tiles: [0, 0, 0, 0, 0, 0],
            generateColliders: true, physicsLayer: 1, layerMask: 0xFFFFFFFF, sortOrder: -5,
          },
        },
      },
      // Crisp Tilemap showcase platform (auto-merges 4 tiles into 1 solid Ground collider with zero seams)
      {
        editorId: 'tiled_alcove',
        name: 'Tiled Sky Bridge',
        category: 'Ground',
        components: {
          transform: { position: [-7.0, 2.2], size: [1, 1], rotation: 0 },
          tilemap: {
            enabled: true,
            objectId: 'grass_tile',
            layer: 'Background',
            tileSize: 1.0,
            width: 4,
            height: 2,
            tiles: [0, 0, 0, 0, -1, -1, -1, -1],
            generateColliders: true,
            physicsLayer: 1,
            layerMask: 0xFFFFFFFF,
            sortOrder: -5,
          },
        },
      },
      // Spring bounce pads
      makeBounce('bounce_left', [-2.6, -2.2], 21.0),
      makeBounce('bounce_right', [9.2, 2.1], 20.0),
      // Hazard spikes on floor
      {
        editorId: 'spikes_mid',
        name: 'Floor Spikes',
        category: 'Enemy',
        components: {
          transform: { position: [3.2, -2.2], size: [2.2, 0.6], rotation: 0 },
          sprite: { objectId: 'hazard_spike', frameIndex: 0, layer: 'Foreground' },
          collider: { autoBounds: true, isTrigger: true },
          script: { path: 'scripts/hazard.py', class: 'Hazard', properties: { spawn_x: -4.5, spawn_y: -1.0 } },
        },
      },
      // Collectible animated coins
      makeCoin('coin_1', [-6.1, 0.7]),
      makeCoin('coin_2', [-4.7, 0.7]),
      makeCoin('coin_3', [0, 1.1]),
      makeCoin('coin_4', [7.2, 2.3]),
      makeCoin('coin_5', [0.2, 5.3]),
      makeCoin('coin_6', [1.5, 5.3]),
      // Summit goal flag
      {
        editorId: 'goal_flag',
        name: 'Summit Flag',
        category: 'Environment',
        components: {
          transform: { position: [3.3, 5.45], size: [1.2, 1.6], rotation: 0 },
          sprite: { objectId: 'goal_flag', frameIndex: 0, layer: 'Foreground' },
          animator: makeAnim('goal_flag', 1.0),
          collider: { autoBounds: true, isTrigger: true },
          particles: {
            enabled: true, emitting: true, emitRate: 12, burstCount: 28, burstOnStart: false,
            lifetimeMin: 0.4, lifetimeMax: 0.9, speedMin: 0.5, speedMax: 1.8,
            angleDeg: 90, spreadDeg: 110, gravity: 0.6, drag: 1.2,
            sizeStart: 0.2, sizeEnd: 0.02,
            colorStart: [0.45, 0.95, 0.72, 0.95], colorEnd: [1.0, 0.9, 0.35, 0],
            shape: 'spark', additive: true, localOffset: [0, 0.3], spawnRadius: 0.4,
          },
          light2d: {
            enabled: true, color: [0.45, 0.98, 0.72], intensity: 1.5, radius: 5.5, falloff: 1.5,
            innerAngleDeg: 360, outerAngleDeg: 360, flicker: 0.06, glow: 0.24, localOffset: [0, 0.2],
          },
          script: { path: 'scripts/goal.py', class: 'GoalFlag', properties: { bonus: 50 } },
        },
      },
    ],
    relationships: [],
  }, null, 2);
}

function carScene() {
  const makeBoost = (id, pos, rot, dirX, dirY) => ({
    editorId: id,
    name: 'Nitro Strip',
    category: 'Environment',
    components: {
      transform: { position: pos, size: [1.3, 2.2], rotation: rot },
      sprite: { objectId: 'boost_pad', frameIndex: 0, layer: 'Background' },
      animator: makeAnim('boost_pad', 1.0),
      collider: { autoBounds: true, isTrigger: true },
      effector: { enabled: true, mode: 'impulse', direction: [dirX, dirY], strength: 22.0, preservePerpendicular: true },
      particles: {
        enabled: true, emitting: true, emitRate: 14, burstCount: 16, burstOnStart: false,
        lifetimeMin: 0.2, lifetimeMax: 0.45, speedMin: 1.0, speedMax: 2.8,
        angleDeg: Math.round((Math.atan2(dirY, dirX) * 180) / Math.PI), spreadDeg: 40,
        gravity: 0, drag: 2.0, sizeStart: 0.18, sizeEnd: 0.02,
        colorStart: [0.35, 0.88, 1.0, 0.9], colorEnd: [0.2, 0.4, 1.0, 0],
        shape: 'spark', additive: true, localOffset: [0, 0], spawnRadius: 0.4,
      },
    },
  });

  const trackW = 28, trackH = 19;
  const trackTiles = new Array(trackW * trackH).fill(-1);
  for (let c = 0; c < trackW; c++) { trackTiles[c] = 0; trackTiles[(trackH - 1) * trackW + c] = 0; }
  for (let r = 0; r < trackH; r++) { trackTiles[r * trackW] = 0; trackTiles[r * trackW + (trackW - 1)] = 0; }
  for (let r = 7; r <= 11; r++) {
    for (let c = 8; c <= 19; c++) trackTiles[r * trackW + c] = 0;
  }

  const makeCone = (id, pos) => ({
    editorId: id,
    name: 'Traffic Cone',
    category: 'Environment',
    components: {
      transform: { position: pos, size: [0.55, 0.55], rotation: 0 },
      sprite: { objectId: 'traffic_cone', frameIndex: 0, layer: 'Foreground' },
      collider: { autoBounds: true, isTrigger: false },
      rigidbody: { bodyType: 'Dynamic', drag: 5, useGravity: false, gravityScale: 0, mass: 0.35, elasticity: 0.4 },
    },
  });

  return JSON.stringify({
    camera: {
      position: [0, -4.5],
      scale: 1.45,
      followPlayer: true,
      smoothness: 10,
      followOffset: [0, 0],
      deadzone: [0.5, 0.5],
      lookAhead: 0.25,
      useBounds: true,
      boundsMin: [-15.5, -10.5],
      boundsMax: [15.5, 10.5],
    },
    settings: { playerPrefab: 'player', spawnPosition: [0, -5.2] },
    entities: [
      {
        ...makeBackdrop('track_asphalt', 'Track Surface', [0, 0], [2, 2], 'asphalt_tile'),
        components: {
          ...makeBackdrop('track_asphalt', 'Track Surface', [0, 0], [2, 2], 'asphalt_tile').components,
          parallax: { enabled: true, factor: [1.0, 1.0], repeatX: true, repeatY: true, autoScroll: [0, 0], sortOrder: -20 },
        },
      },
      // Crisp auto-merged motorsport barriers & center island (greedy-merges into 5 solid colliders)
      {
        editorId: 'track_barriers',
        name: 'Track Barriers',
        category: 'Environment',
        components: {
          transform: { position: [-14, -9.5], size: [1, 1], rotation: 0 },
          tilemap: {
            enabled: true, objectId: 'track_barrier', layer: 'Foreground', tileSize: 1.0,
            width: trackW, height: trackH, tiles: trackTiles,
            generateColliders: true, physicsLayer: 1, layerMask: 0xFFFFFFFF, sortOrder: 0,
          },
        },
      },
      // Checkered start / finish line trigger on south straight
      {
        editorId: 'finish_line',
        name: 'Start / Finish Line',
        category: 'Environment',
        components: {
          transform: { position: [2.2, -5.7], size: [5.4, 0.9], rotation: 1.5708 },
          sprite: { objectId: 'finish_line', frameIndex: 0, layer: 'Background' },
          collider: { autoBounds: true, isTrigger: true },
          script: { path: 'scripts/lap_counter.py', class: 'FinishLine', properties: { min_lap_seconds: 3.5 } },
        },
      },
      // Straightaway boost strips
      makeBoost('boost_north', [0, 5.8], 1.5708, -1.0, 0.0),
      makeBoost('boost_south', [-4.5, -5.8], -1.5708, 1.0, 0.0),
      // Knockable corner cones
      makeCone('cone_1', [8.5, -3.5]),
      makeCone('cone_2', [9.5, 3.5]),
      makeCone('cone_3', [-8.5, 3.5]),
      makeCone('cone_4', [-9.5, -3.5]),
    ],
    relationships: [],
  }, null, 2);
}

function topdownScene() {
  const makeCrate = (id, pos, size = [1.6, 1.6]) =>
    makeSolidTile(id, 'Supply Crate', pos, size, 'crate_cover', 'Environment', 'Foreground');

  const makeDrone = (id, name, pos, radius, speed) => ({
    editorId: id,
    name,
    category: 'Enemy',
    components: {
      transform: { position: pos, size: [1.05, 1.05], rotation: 0 },
      sprite: { objectId: 'drone_bot', frameIndex: 0, layer: 'Foreground' },
      animator: makeAnim('drone_bot', 1.0),
      collider: { autoBounds: true, isTrigger: true },
      light2d: {
        enabled: true, color: [1.0, 0.35, 0.25], intensity: 1.3, radius: 4.5, falloff: 1.6,
        innerAngleDeg: 360, outerAngleDeg: 360, flicker: 0.08, glow: 0.22, localOffset: [0, 0],
      },
      script: {
        path: 'scripts/drone_patrol.py',
        class: 'TargetDrone',
        properties: { hp: 3, orbit_radius: radius, speed, respawn_time: 5.0 },
      },
    },
  });

  const makeMedkit = (id, pos) => ({
    editorId: id,
    name: 'Medkit',
    category: 'Environment',
    components: {
      transform: { position: pos, size: [0.75, 0.75], rotation: 0 },
      sprite: { objectId: 'medkit', frameIndex: 0, layer: 'Foreground' },
      animator: makeAnim('medkit', 1.0),
      collider: { autoBounds: true, isTrigger: true },
      light2d: {
        enabled: true, color: [0.3, 1.0, 0.55], intensity: 1.2, radius: 4.2, falloff: 1.6,
        innerAngleDeg: 360, outerAngleDeg: 360, flicker: 0.04, glow: 0.2, localOffset: [0, 0],
      },
      script: { path: 'scripts/pickup_medkit.py', class: 'Medkit', properties: { heal: 35, respawn_time: 8.0 } },
    },
  });

  const arenaW = 23, arenaH = 17;
  const arenaTiles = new Array(arenaW * arenaH).fill(-1);
  for (let c = 0; c < arenaW; c++) { arenaTiles[c] = 0; arenaTiles[(arenaH - 1) * arenaW + c] = 0; }
  for (let r = 0; r < arenaH; r++) { arenaTiles[r * arenaW] = 0; arenaTiles[r * arenaW + (arenaW - 1)] = 0; }

  return JSON.stringify({
    camera: {
      position: [0, 0],
      scale: 1.25,
      followPlayer: true,
      smoothness: 10,
      followOffset: [0, 0],
      deadzone: [0.4, 0.4],
      lookAhead: 0.12,
      useBounds: true,
      boundsMin: [-12.5, -9.5],
      boundsMax: [12.5, 9.5],
    },
    lighting: { enabled: true, ambientColor: [0.55, 0.62, 0.74], ambientIntensity: 0.68 },
    settings: { playerPrefab: 'player', spawnPosition: [0, -4.5] },
    entities: [
      {
        ...makeBackdrop('arena_deck', 'Arena Deck', [0, 0], [2, 2], 'arena_floor'),
        components: {
          ...makeBackdrop('arena_deck', 'Arena Deck', [0, 0], [2, 2], 'arena_floor').components,
          parallax: { enabled: true, factor: [1.0, 1.0], repeatX: true, repeatY: true, autoScroll: [0, 0], sortOrder: -20 },
        },
      },
      {
        editorId: 'arena_bulkheads',
        name: 'Arena Bulkheads',
        category: 'Environment',
        components: {
          transform: { position: [-11.5, -8.5], size: [1, 1], rotation: 0 },
          tilemap: {
            enabled: true, objectId: 'arena_wall', layer: 'Foreground', tileSize: 1.0,
            width: arenaW, height: arenaH, tiles: arenaTiles,
            generateColliders: true, physicsLayer: 1, layerMask: 0xFFFFFFFF, sortOrder: 0,
          },
        },
      },
      // Symmetrical cover crates
      makeCrate('cover_nw', [-5.0, 2.5]),
      makeCrate('cover_ne', [5.0, 2.5]),
      makeCrate('cover_sw', [-5.0, -2.5]),
      makeCrate('cover_se', [5.0, -2.5]),
      makeSolidTile('center_pillar', 'Center Pillar', [0, 0.5], [2.2, 1.4], 'arena_wall', 'Environment', 'Foreground'),
      // Patrolling enemy target drones
      makeDrone('drone_west', 'Drone Alpha', [-4.5, 4.8], 2.2, 1.4),
      makeDrone('drone_east', 'Drone Beta', [4.5, 4.8], 2.4, -1.6),
      // Respawning medkits
      makeMedkit('medkit_left', [-8.5, 0]),
      makeMedkit('medkit_right', [8.5, 0]),
      // 0ms predicted speed zones (pure Physics Effector, no Python needed)
      {
        editorId: 'speed_pad_left',
        name: 'Speed Zone West',
        category: 'Environment',
        components: {
          transform: { position: [-5.0, 0], size: [2.0, 2.0], rotation: 0 },
          collider: { autoBounds: true, isTrigger: true },
          effector: { enabled: true, mode: 'surface', direction: [0, 1], strength: 1.5, preservePerpendicular: true },
        },
      },
      {
        editorId: 'speed_pad_right',
        name: 'Speed Zone East',
        category: 'Environment',
        components: {
          transform: { position: [5.0, 0], size: [2.0, 2.0], rotation: 0 },
          collider: { autoBounds: true, isTrigger: true },
          effector: { enabled: true, mode: 'surface', direction: [0, 1], strength: 1.5, preservePerpendicular: true },
        },
      },
    ],
    relationships: [],
  }, null, 2);
}

function spaceScene() {
  const makeAsteroid = (id, pos, size, dx, dy, spin) => ({
    editorId: id,
    name: 'Asteroid',
    category: 'Environment',
    components: {
      transform: { position: pos, size: [size, size], rotation: 0 },
      sprite: { objectId: 'asteroid', frameIndex: 0, layer: 'Foreground' },
      collider: { autoBounds: true, isTrigger: false },
      rigidbody: { bodyType: 'Kinematic', useGravity: false, gravityScale: 0 },
      script: {
        path: 'scripts/asteroid_drift.py',
        class: 'AsteroidDrift',
        properties: { drift_x: dx, drift_y: dy, spin_speed: spin, bound_x: 11.5, bound_y: 7.5 },
      },
    },
  });

  const makeCrystal = (id, pos) => ({
    editorId: id,
    name: 'Warp Crystal',
    category: 'Environment',
    components: {
      transform: { position: pos, size: [0.8, 0.8], rotation: 0 },
      sprite: { objectId: 'power_crystal', frameIndex: 0, layer: 'Foreground' },
      animator: makeAnim('power_crystal', 1.0),
      collider: { autoBounds: true, isTrigger: true },
      light2d: {
        enabled: true, color: [0.38, 0.88, 1.0], intensity: 1.6, radius: 5.5, falloff: 1.5,
        innerAngleDeg: 360, outerAngleDeg: 360, flicker: 0.06, glow: 0.3, localOffset: [0, 0],
      },
      script: { path: 'scripts/crystal.py', class: 'WarpCrystal', properties: { value: 25, respawn_time: 6.0 } },
    },
  });

  const secW = 28, secH = 20;
  const secTiles = new Array(secW * secH).fill(-1);
  for (let c = 0; c < secW; c++) { secTiles[c] = 0; secTiles[(secH - 1) * secW + c] = 0; }
  for (let r = 0; r < secH; r++) { secTiles[r * secW] = 0; secTiles[r * secW + (secW - 1)] = 0; }

  return JSON.stringify({
    camera: {
      position: [0, 0],
      scale: 1.4,
      followPlayer: true,
      smoothness: 8,
      followOffset: [0, 0],
      deadzone: [0.6, 0.6],
      lookAhead: 0.22,
      useBounds: true,
      boundsMin: [-15, -11],
      boundsMax: [15, 11],
    },
    lighting: { enabled: true, ambientColor: [0.42, 0.48, 0.68], ambientIntensity: 0.56 },
    settings: { playerPrefab: 'player', spawnPosition: [0, -4.0] },
    entities: [
      {
        ...makeBackdrop('cosmos', 'Starfield', [0, 0], [28, 20], 'space_backdrop'),
        components: {
          ...makeBackdrop('cosmos', 'Starfield', [0, 0], [28, 20], 'space_backdrop').components,
          parallax: { enabled: true, factor: [0.35, 0.35], repeatX: true, repeatY: true, autoScroll: [-0.25, 0.0], sortOrder: -20 },
        },
      },
      // Crisp auto-merged orbital sector perimeter (greedy-merges into 4 solid colliders)
      {
        editorId: 'sector_perimeter',
        name: 'Sector Perimeter',
        category: 'Environment',
        components: {
          transform: { position: [-14, -10], size: [1, 1], rotation: 0 },
          tilemap: {
            enabled: true, objectId: 'station_wall', layer: 'Foreground', tileSize: 1.0,
            width: secW, height: secH, tiles: secTiles,
            generateColliders: true, physicsLayer: 1, layerMask: 0xFFFFFFFF, sortOrder: 0,
          },
        },
      },
      // Drifting asteroids
      makeAsteroid('ast_1', [-6.5, 4.2], 2.1, 1.2, -0.6, 0.7),
      makeAsteroid('ast_2', [6.2, 3.8], 2.4, -0.9, -0.8, -0.5),
      makeAsteroid('ast_3', [-5.8, -3.5], 1.8, 0.8, 1.1, 0.9),
      makeAsteroid('ast_4', [7.0, -4.0], 2.0, -1.1, 0.7, -0.8),
      // Collectible pulsing warp crystals
      makeCrystal('crys_1', [0, 4.5]),
      makeCrystal('crys_2', [-8.5, 0.5]),
      makeCrystal('crys_3', [8.5, 0.5]),
      makeCrystal('crys_4', [-3.5, 1.5]),
      makeCrystal('crys_5', [3.5, 1.5]),
      // Central 0ms predicted radial gravity well (pure Physics Effector)
      {
        editorId: 'gravity_well',
        name: 'Gravity Well',
        category: 'Environment',
        components: {
          transform: { position: [0, 0], size: [4.2, 4.2], rotation: 0 },
          collider: { autoBounds: true, isTrigger: true },
          effector: { enabled: true, mode: 'radial', direction: [0, 1], strength: -12.0, preservePerpendicular: true },
        },
      },
    ],
    relationships: [],
  }, null, 2);
}

function starterScene(template = 'platformer') {
  const key = normalizeTemplate(template);
  if (key === 'platformer') return platformerScene();
  if (key === 'car') return carScene();
  if (key === 'topdown') return topdownScene();
  if (key === 'space') return spaceScene();
  return JSON.stringify({
    camera: { position: [0, 0], scale: 1, followPlayer: true, smoothness: 8 },
    settings: { playerPrefab: 'player', spawnPosition: [0, 0] },
    entities: [],
    relationships: [],
  }, null, 2);
}

// ============================================================
// DEFAULT PROJECT SETTINGS (KEYBINDS + CATEGORIES) PER GENRE
// ============================================================

function starterSettings(template = 'platformer') {
  const key = normalizeTemplate(template);
  const base = {
    defaultPlayerPrefab: 'player',
    initialScene: 'main',
    preventPlayerPushing: true,
    playersTransparent: false,
  };
  if (key === 'platformer') {
    return {
      ...base,
      keybinds: [
        { key: 'A / D', action: 'Move Left / Right' },
        { key: 'Space', action: 'Jump' },
        { key: 'Left Click', action: 'Fire Energy Bolt' },
      ],
    };
  }
  if (key === 'car') {
    return {
      ...base,
      keybinds: [
        { key: 'W / S', action: 'Throttle / Brake & Reverse' },
        { key: 'A / D', action: 'Steer Left / Right' },
        { key: 'Space', action: 'Nitro Boost' },
      ],
    };
  }
  if (key === 'topdown') {
    return {
      ...base,
      keybinds: [
        { key: 'W A S D', action: 'Move Trooper' },
        { key: 'Mouse', action: 'Aim Blaster' },
        { key: 'Left Click', action: 'Fire Plasma Orb' },
      ],
    };
  }
  if (key === 'space') {
    return {
      ...base,
      keybinds: [
        { key: 'W / S', action: 'Main Thrusters / Brake' },
        { key: 'A / D', action: 'Rotate Starfighter' },
        { key: 'Left Click', action: 'Fire Twin Lasers' },
        { key: 'Space', action: 'Warp Dash' },
      ],
    };
  }
  return {
    ...base,
    keybinds: [
      { key: 'W A S D', action: 'Move' },
    ],
  };
}

// ============================================================
// PYTHON GAMEPLAY SCRIPTS (VERIFIED AGAINST scripting/bindings.cpp)
// ============================================================

const PLATFORMER_PLAYER_SCRIPT = `"""Skybound Platformer player controller companion.
Move with A / D, jump with Space, and Left-Click to fire energy bolts!"""
import shawnty


class Player:
    bullet_prefab: shawnty.Prefab = "bullet"
    bullet_speed = 16.0
    bullet_lifetime = 1.8

    def OnStart(self, entity, input):
        self.score = 0
        self._update_hud(entity)

    def add_score(self, entity, points):
        self.score += int(points)
        self._update_hud(entity)

    def _update_hud(self, entity):
        shawnty.set_hud(
            "score",
            f"Score: {self.score}   |   A/D Move  Space Jump  Click Shoot",
            x=24,
            y=24,
            color=(0.95, 0.88, 0.45),
            player=entity,
        )

    def OnUpdate(self, entity, dt, input):
        if input.is_mouse_pressed(shawnty.MOUSE_LEFT) and self.bullet_prefab:
            direction = (input.get_aim() - entity.position).normalized()
            if direction.length() < 0.01:
                direction = shawnty.Vec2(1.0, 0.0)
            bullet = shawnty.spawn(self.bullet_prefab, entity.position + direction * 1.1)
            rb = bullet.get_rigidbody()
            if rb:
                rb.velocity = direction * self.bullet_speed
            shawnty.after(self.bullet_lifetime, bullet.destroy)
`;

const PLATFORMER_COIN_SCRIPT = `"""Spinning collectible coin that awards points and respawns after a delay."""
import shawnty


class Coin:
    value = 10
    respawn_time = 6.0

    def OnStart(self, entity, input):
        self.home = entity.position
        self.collected = False

    def OnTriggerEnter(self, entity, other, input):
        if self.collected or other.get_category() != "Player":
            return
        self.collected = True
        p = other.get_script("Player")
        if p and hasattr(p, "add_score"):
            p.add_score(other, self.value)
        shawnty.play_sound("coin", volume=0.75, entity=entity)
        shawnty.emit_particles(entity.position, count=14, color=(1.0, 0.92, 0.35, 1.0), color_end=(1.0, 0.45, 0.1, 0.0), speed=3.6, spread=360.0, shape="spark")
        entity.position = shawnty.Vec2(self.home.x, 9999.0)
        shawnty.after(self.respawn_time, lambda: self._respawn(entity))

    def _respawn(self, entity):
        if entity.is_alive():
            entity.position = self.home
            self.collected = False
`;

const PLATFORMER_HAZARD_SCRIPT = `"""Hazard spikes that send players safely back to spawn."""
import shawnty


class Hazard:
    spawn_x = -7.0
    spawn_y = -1.0

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        other.position = shawnty.Vec2(self.spawn_x, self.spawn_y)
        rb = other.get_rigidbody()
        if rb:
            rb.velocity = shawnty.Vec2(0.0, 0.0)
        shawnty.play_sound("hit", volume=0.8, player=other)
        shawnty.camera_shake(0.42, 0.22, player=other)
        shawnty.set_hud("alert", "Ouch! Respawned at start", x=24, y=56, color=(1.0, 0.42, 0.4), player=other)
        shawnty.after(1.6, lambda: shawnty.clear_hud("alert", player=other))
`;

const PLATFORMER_GOAL_SCRIPT = `"""Summit flag checkpoint that celebrates reaching the top."""
import shawnty


class GoalFlag:
    bonus = 50

    def OnStart(self, entity, input):
        self.cooldowns = {}

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        now = shawnty.time()
        pid = other.get_id()
        if now - self.cooldowns.get(pid, -10.0) < 5.0:
            return
        self.cooldowns[pid] = now
        p = other.get_script("Player")
        if p and hasattr(p, "add_score"):
            p.add_score(other, self.bonus)
        shawnty.play_sound("win", volume=0.85, player=other)
        shawnty.camera_shake(0.32, 0.28, player=other)
        entity.burst_particles(32)
        shawnty.set_hud("alert", f"Summit Reached! +{self.bonus}", x=24, y=56, color=(0.45, 0.95, 0.72), player=other)
        shawnty.after(2.5, lambda: shawnty.clear_hud("alert", player=other))
`;

const NITRO_SCRIPT = `"""Circuit Drift Racer nitro boost & live speedometer HUD.
Drive with W/S (throttle/brake), A/D (steer), and hold Space for Nitro!"""
import shawnty


class NitroBoost:
    normal_speed = 12.0
    boost_speed = 20.0

    def OnUpdate(self, entity, dt, input):
        if input.is_key_pressed(shawnty.KEY_SPACE):
            shawnty.play_sound("boost", volume=0.7, player=entity)
            shawnty.camera_shake(0.24, 0.18, player=entity)
            shawnty.emit_particles(entity.position, count=14, color=(0.35, 0.85, 1.0, 1.0), color_end=(0.2, 0.35, 1.0, 0.0), speed=3.2, spread=120.0, gravity=0.0, shape="circle")
        ctrl = entity.get_controller()
        boosting = input.is_key_down(shawnty.KEY_SPACE)
        if ctrl:
            ctrl.speed = self.boost_speed if boosting else self.normal_speed
        rb = entity.get_rigidbody()
        if rb:
            speed = rb.velocity.length()
            tag = " [NITRO]" if boosting else ""
            shawnty.set_hud("speed", f"Speed: {speed:.1f} u/s{tag}", x=24, y=24, color=(0.95, 0.9, 0.35), player=entity)
`;

const LAP_COUNTER_SCRIPT = `"""Checkered Start/Finish line that tracks laps and best lap time per player."""
import shawnty


class FinishLine:
    min_lap_seconds = 3.5

    def OnStart(self, entity, input):
        self.state = {}

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        now = shawnty.time()
        pid = other.get_id()
        st = self.state.get(pid)
        if st is None:
            self.state[pid] = {"laps": 0, "last": now, "best": None}
            shawnty.set_hud("lap", "Lap 1 started!", x=24, y=56, color=(0.48, 0.82, 1.0), player=other)
            return
        elapsed = now - st["last"]
        if elapsed < self.min_lap_seconds:
            return
        st["laps"] += 1
        st["last"] = now
        if st["best"] is None or elapsed < st["best"]:
            st["best"] = elapsed
        shawnty.play_sound("win", volume=0.8, player=other)
        shawnty.set_hud(
            "lap",
            f"Laps: {st['laps']}  |  Last: {elapsed:.2f}s  |  Best: {st['best']:.2f}s",
            x=24,
            y=56,
            color=(0.45, 0.95, 0.72),
            player=other,
        )
`;

const TOPDOWN_PLAYER_SCRIPT = `"""Neon Arena Shooter player weapon, HP, and score HUD.
Move with WASD, aim with the mouse, and Left-Click to fire plasma orbs!"""
import shawnty


class Player:
    bullet_prefab: shawnty.Prefab = "bullet"
    bullet_speed = 18.0
    bullet_lifetime = 1.5
    max_hp = 100

    def OnStart(self, entity, input):
        self.hp = self.max_hp
        self.score = 0
        self.active_orbs = set()
        self._update_hud(entity)

    def add_score(self, entity, points):
        self.score += int(points)
        self._update_hud(entity)

    def heal(self, entity, amount):
        self.hp = min(self.max_hp, self.hp + int(amount))
        self._update_hud(entity)

    def _update_hud(self, entity):
        shawnty.set_hud(
            "arena_hud",
            f"HP: {self.hp}/{self.max_hp}   |   Score: {self.score}   |   Click to Shoot",
            x=24,
            y=24,
            color=(0.48, 0.85, 1.0),
            player=entity,
        )

    def OnUpdate(self, entity, dt, input):
        if input.is_mouse_pressed(shawnty.MOUSE_LEFT) and self.bullet_prefab:
            direction = (input.get_aim() - entity.position).normalized()
            if direction.length() < 0.01:
                direction = shawnty.Vec2(0.0, 1.0)
            orb = shawnty.spawn(self.bullet_prefab, entity.position + direction * 1.0)
            orb_id = orb.get_id()
            self.active_orbs.add(orb_id)
            rb = orb.get_rigidbody()
            if rb:
                rb.velocity = direction * self.bullet_speed
            shawnty.play_sound("laser", volume=0.65, entity=entity)
            shawnty.camera_shake(0.08, 0.08, player=entity)
            def _expire(o=orb, oid=orb_id):
                self.active_orbs.discard(oid)
                if o.is_alive():
                    o.destroy()
            shawnty.after(self.bullet_lifetime, _expire)
`;

const TOPDOWN_DRONE_SCRIPT = `"""Orbiting target drone that takes plasma hits, awards score, and respawns."""
import math
import shawnty


class TargetDrone:
    hp = 3
    orbit_radius = 2.2
    speed = 1.4
    respawn_time = 5.0

    def OnStart(self, entity, input):
        self.center = entity.position
        self.angle = 0.0
        self.current_hp = int(self.hp)
        self.dead = False

    def OnUpdate(self, entity, dt, input):
        if self.dead:
            return
        self.angle += dt * self.speed
        x = self.center.x + math.cos(self.angle) * self.orbit_radius
        y = self.center.y + math.sin(self.angle) * (self.orbit_radius * 0.65)
        entity.position = shawnty.Vec2(x, y)

    def _find_shooter(self, projectile_id):
        for pl in shawnty.get_players():
            sc = pl.get_script("Player")
            if sc and hasattr(sc, "active_orbs") and projectile_id in sc.active_orbs:
                sc.active_orbs.discard(projectile_id)
                return pl, sc
        return None, None

    def OnTriggerEnter(self, entity, other, input):
        if self.dead or other.get_category() != "Projectile":
            return
        shooter, shooter_sc = self._find_shooter(other.get_id())
        other.destroy()
        self.current_hp -= 1
        shawnty.play_sound("hit", volume=0.75, entity=entity)
        if shooter is not None:
            shawnty.camera_shake(0.2, 0.14, player=shooter)
        shawnty.emit_particles(entity.position, count=12, color=(0.48, 0.85, 1.0, 1.0), color_end=(1.0, 0.35, 0.25, 0.0), speed=4.2, spread=360.0, gravity=0.0, shape="spark")
        if self.current_hp <= 0:
            if shooter is not None:
                shawnty.camera_shake(0.55, 0.3, player=shooter)
            shawnty.emit_particles(entity.position, count=28, color=(1.0, 0.75, 0.25, 1.0), color_end=(1.0, 0.2, 0.1, 0.0), speed=6.0, spread=360.0, gravity=0.0, size=0.3, lifetime=0.6, shape="circle")
            self.dead = True
            entity.position = shawnty.Vec2(self.center.x, 9999.0)
            if shooter is not None and shooter_sc and hasattr(shooter_sc, "add_score"):
                shooter_sc.add_score(shooter, 25)
            shawnty.after(self.respawn_time, lambda: self._respawn(entity))

    def _respawn(self, entity):
        if entity.is_alive():
            self.current_hp = int(self.hp)
            self.dead = False
            entity.position = self.center
`;

const TOPDOWN_MEDKIT_SCRIPT = `"""Respawning medkit pickup that restores player HP."""
import shawnty


class Medkit:
    heal = 35
    respawn_time = 8.0

    def OnStart(self, entity, input):
        self.home = entity.position
        self.taken = False

    def OnTriggerEnter(self, entity, other, input):
        if self.taken or other.get_category() != "Player":
            return
        self.taken = True
        p = other.get_script("Player")
        if p and hasattr(p, "heal"):
            p.heal(other, self.heal)
        shawnty.play_sound("pickup", volume=0.8, player=other)
        shawnty.emit_particles(entity.position, count=14, color=(0.35, 1.0, 0.55, 1.0), color_end=(0.2, 0.85, 0.45, 0.0), speed=3.0, spread=360.0, gravity=0.0, shape="circle")
        entity.position = shawnty.Vec2(self.home.x, 9999.0)
        shawnty.after(self.respawn_time, lambda: self._respawn(entity))

    def _respawn(self, entity):
        if entity.is_alive():
            entity.position = self.home
            self.taken = False
`;

const SPACE_PLAYER_SCRIPT = `"""Starfield Dogfight ship systems: twin lasers, Space warp dash, and score HUD."""
import math
import shawnty


class Starfighter:
    laser_prefab: shawnty.Prefab = "laser"
    laser_speed = 22.0
    dash_impulse = 11.0
    dash_cooldown = 1.5

    def OnStart(self, entity, input):
        self.score = 0
        self.last_dash = -10.0
        self._update_hud(entity, True)

    def add_score(self, entity, points):
        self.score += int(points)
        self._update_hud(entity, shawnty.time() - self.last_dash >= self.dash_cooldown)

    def _update_hud(self, entity, warp_ready):
        warp = "WARP READY (Space)" if warp_ready else "Recharging..."
        shawnty.set_hud(
            "space_hud",
            f"Crystals: {self.score}   |   {warp}   |   Click to Fire",
            x=24,
            y=24,
            color=(0.74, 0.62, 1.0),
            player=entity,
        )

    def OnUpdate(self, entity, dt, input):
        now = shawnty.time()
        ready = (now - self.last_dash) >= self.dash_cooldown
        if input.is_key_pressed(shawnty.KEY_SPACE) and ready:
            self.last_dash = now
            tr = entity.get_transform()
            rb = entity.get_rigidbody()
            if tr and rb:
                rot = tr.rotation
                fwd = shawnty.Vec2(-math.sin(rot), math.cos(rot))
                rb.velocity = rb.velocity + fwd * self.dash_impulse
            shawnty.play_sound("boost", volume=0.75, player=entity)
            shawnty.camera_shake(0.28, 0.2, player=entity)
            shawnty.emit_particles(entity.position, count=18, color=(0.7, 0.55, 1.0, 1.0), color_end=(0.25, 0.75, 1.0, 0.0), speed=4.2, spread=180.0, gravity=0.0, shape="spark")
            self._update_hud(entity, False)
            shawnty.after(self.dash_cooldown, lambda: entity.is_alive() and self._update_hud(entity, True))

        if input.is_mouse_pressed(shawnty.MOUSE_LEFT) and self.laser_prefab:
            direction = (input.get_aim() - entity.position).normalized()
            if direction.length() < 0.01:
                direction = shawnty.Vec2(0.0, 1.0)
            bolt = shawnty.spawn(self.laser_prefab, entity.position + direction * 1.1)
            tr = bolt.get_transform()
            if tr:
                tr.rotation = math.atan2(direction.y, direction.x) - math.pi / 2.0
            rb = bolt.get_rigidbody()
            if rb:
                rb.velocity = direction * self.laser_speed
            shawnty.play_sound("laser", volume=0.6, entity=entity)
            shawnty.after(1.4, bolt.destroy)
`;

const SPACE_ASTEROID_SCRIPT = `"""Slowly spinning and drifting asteroid that bounces within sector bounds."""
import shawnty


class AsteroidDrift:
    drift_x = 1.0
    drift_y = -0.6
    spin_speed = 0.7
    bound_x = 11.5
    bound_y = 7.5

    def OnStart(self, entity, input):
        self.vx = float(self.drift_x)
        self.vy = float(self.drift_y)

    def OnUpdate(self, entity, dt, input):
        tr = entity.get_transform()
        if not tr:
            return
        tr.rotation = tr.rotation + self.spin_speed * dt
        pos = tr.position
        nx = pos.x + self.vx * dt
        ny = pos.y + self.vy * dt
        if abs(nx) > self.bound_x:
            self.vx = -self.vx
            nx = max(-self.bound_x, min(self.bound_x, nx))
        if abs(ny) > self.bound_y:
            self.vy = -self.vy
            ny = max(-self.bound_y, min(self.bound_y, ny))
        tr.position = shawnty.Vec2(nx, ny)
`;

const SPACE_CRYSTAL_SCRIPT = `"""Pulsing warp crystal collectible that awards points and respawns."""
import shawnty


class WarpCrystal:
    value = 25
    respawn_time = 6.0

    def OnStart(self, entity, input):
        self.home = entity.position
        self.taken = False

    def OnTriggerEnter(self, entity, other, input):
        if self.taken or other.get_category() != "Player":
            return
        self.taken = True
        p = other.get_script("Starfighter")
        if p and hasattr(p, "add_score"):
            p.add_score(other, self.value)
        shawnty.play_sound("pickup", volume=0.8, entity=entity)
        shawnty.camera_shake(0.18, 0.14, player=other)
        shawnty.emit_particles(entity.position, count=18, color=(0.82, 0.55, 1.0, 1.0), color_end=(0.35, 0.85, 1.0, 0.0), speed=3.8, spread=360.0, gravity=0.0, shape="spark")
        entity.position = shawnty.Vec2(self.home.x, 9999.0)
        shawnty.after(self.respawn_time, lambda: self._respawn(entity))

    def _respawn(self, entity):
        if entity.is_alive():
            entity.position = self.home
            self.taken = False
`;

// ============================================================
// PREFABS PER GENRE
// ============================================================

function platformerPlayerPrefab() {
  return JSON.stringify({
    version: 1,
    prefab: {
      name: 'Player',
      category: 'Player',
      components: {
        transform: { position: [0, 0], size: [1.05, 1.05], rotation: 0 },
        sprite: { objectId: 'hero_runner', frameIndex: 0, layer: 'Player' },
        animator: makeAnim('hero_runner', 1.0),
        collider: { autoBounds: true },
        rigidbody: { bodyType: 'Dynamic', drag: 2, useGravity: true, gravityScale: 2 },
        controller: {
          type: 'platformer',
          speed: 5.5,
          jump: 18,
          groundCategories: ['Ground', 'Environment'],
        },
        script: { path: 'scripts/player.py', class: 'Player' },
      },
    },
  }, null, 2);
}

function projectilePrefab(name, objectId, size, animated = true) {
  const components = {
    transform: { position: [0, 0], size, rotation: 0 },
    sprite: { objectId, frameIndex: 0, layer: 'Foreground' },
    collider: { autoBounds: true, isTrigger: true },
    rigidbody: { bodyType: 'Kinematic', useGravity: false },
  };
  if (animated) components.animator = makeAnim(objectId, 1.0);
  return JSON.stringify({
    version: 1,
    prefab: { name, category: 'Projectile', components },
  }, null, 2);
}

function carPlayerPrefab() {
  return JSON.stringify({
    version: 1,
    prefab: {
      name: 'Player',
      category: 'Player',
      components: {
        transform: { position: [0, -5.2], size: [0.9, 1.35], rotation: -1.5708 },
        sprite: { objectId: 'race_car', frameIndex: 0, layer: 'Player' },
        collider: { autoBounds: true },
        rigidbody: { bodyType: 'Dynamic', drag: 1.2, useGravity: false, gravityScale: 0 },
        controller: {
          type: 'car',
          speed: 12,
          acceleration: 20,
          damping: 5,
          turnSpeed: 3.4,
          grip: 5.5,
          brakeForce: 1.4,
          reverseFactor: 0.5,
          minSteerSpeed: 1.2,
        },
        scripts: [
          { path: 'scripts/nitro.py', class: 'NitroBoost', properties: { normal_speed: 12.0, boost_speed: 20.0 } },
        ],
      },
    },
  }, null, 2);
}

function topdownPlayerPrefab(withShooter) {
  const components = {
    transform: { position: [0, 0], size: [1.05, 1.05], rotation: 0 },
    sprite: { objectId: withShooter ? 'cyber_trooper' : 'player_box', frameIndex: 0, layer: 'Player' },
    collider: { autoBounds: true },
    rigidbody: { bodyType: 'Dynamic', drag: 4, useGravity: false, gravityScale: 0 },
    controller: { type: 'topdown', speed: 7.5 },
  };
  if (withShooter) {
    components.animator = makeAnim('cyber_trooper', 1.0);
    components.scripts = [{ path: 'scripts/player.py', class: 'Player' }];
  }
  return JSON.stringify({
    version: 1,
    prefab: { name: 'Player', category: 'Player', components },
  }, null, 2);
}

function spacePlayerPrefab() {
  return JSON.stringify({
    version: 1,
    prefab: {
      name: 'Player',
      category: 'Player',
      components: {
        transform: { position: [0, -4.0], size: [1.15, 1.15], rotation: 0 },
        sprite: { objectId: 'starfighter', frameIndex: 0, layer: 'Player' },
        animator: makeAnim('starfighter', 1.0),
        collider: { autoBounds: true },
        rigidbody: { bodyType: 'Dynamic', drag: 0.9, useGravity: false, gravityScale: 0 },
        controller: {
          type: 'spaceship',
          speed: 11,
          acceleration: 18,
          damping: 1.6,
          turnSpeed: 4.2,
        },
        particles: {
          enabled: true, emitting: true, emitRate: 28, burstCount: 16, burstOnStart: false,
          lifetimeMin: 0.14, lifetimeMax: 0.32, speedMin: 1.4, speedMax: 3.0,
          angleDeg: 270, spreadDeg: 35, gravity: 0, drag: 2.2,
          sizeStart: 0.24, sizeEnd: 0.04,
          colorStart: [0.35, 0.85, 1.0, 0.95], colorEnd: [0.15, 0.35, 1.0, 0],
          shape: 'circle', additive: true, localOffset: [0, -0.45], spawnRadius: 0.08,
        },
        scripts: [
          { path: 'scripts/starfighter.py', class: 'Starfighter' },
        ],
      },
    },
  }, null, 2);
}

// ============================================================
// ASSET SEEDING
// ============================================================

function insertSpritePack(insert, projectId, packName) {
  const specs = SPRITE_PACKS[packName] || [];
  for (const spec of specs) {
    insert.run(projectId, 'spritesheets', spec.name, buildSpritesheetText(spec));
    insert.run(projectId, 'animations', spec.name, buildAnimationText(spec));
    insert.run(projectId, 'objects', spec.name, buildObjectText(spec));
  }
  const srcTexDir = path.join(PACKS_DIR, packName, 'textures');
  const dstTexDir = path.join(uploadsDir, projectId, 'textures');
  if (fs.existsSync(srcTexDir)) {
    fs.cpSync(srcTexDir, dstTexDir, { recursive: true });
  }
}

function seedStarterAudio(projectId, filenames) {
  const sfx = getRetroSfxBuffers();
  const dir = path.join(uploadsDir, projectId, 'audio');
  fs.mkdirSync(dir, { recursive: true });
  for (const name of filenames) {
    if (sfx[name]) {
      fs.writeFileSync(path.join(dir, name), sfx[name]);
    }
  }
}

function addStarterAssets(projectId, template = 'platformer') {
  const key = normalizeTemplate(template);
  const insert = db.prepare(
    'INSERT OR REPLACE INTO assets_text (project_id, type, name, content) VALUES (?, ?, ?, ?)'
  );

  // Copy legacy base textures & descriptors (ground_2, player_box) for compatibility & fallback sprites
  const baseFiles = fs.readdirSync(path.join(LEGACY_DIR, 'assets'));
  for (const file of baseFiles) {
    const [type, name] = file.split('__');
    if (type === 'spritesheets' || type === 'animations' || type === 'objects') {
      insert.run(projectId, type, name, fs.readFileSync(path.join(LEGACY_DIR, 'assets', file), 'utf8'));
    }
  }
  fs.cpSync(path.join(LEGACY_DIR, 'textures'), path.join(uploadsDir, projectId, 'textures'), { recursive: true });

  if (key === 'platformer') {
    insertSpritePack(insert, projectId, 'platformer');
    insert.run(projectId, 'prefabs', 'player', platformerPlayerPrefab());
    insert.run(projectId, 'prefabs', 'bullet', projectilePrefab('Energy Bolt', 'energy_bolt', [0.4, 0.4], true));
    insert.run(projectId, 'scripts', 'player.py', PLATFORMER_PLAYER_SCRIPT);
    insert.run(projectId, 'scripts', 'mover.py', fs.readFileSync(path.join(LEGACY_DIR, 'assets', 'scripts__mover.py'), 'utf8'));
    insert.run(projectId, 'scripts', 'coin.py', PLATFORMER_COIN_SCRIPT);
    insert.run(projectId, 'scripts', 'hazard.py', PLATFORMER_HAZARD_SCRIPT);
    insert.run(projectId, 'scripts', 'goal.py', PLATFORMER_GOAL_SCRIPT);
    seedStarterAudio(projectId, ['jump.wav', 'coin.wav', 'laser.wav', 'hit.wav', 'win.wav']);
  } else if (key === 'car') {
    insertSpritePack(insert, projectId, 'car');
    insert.run(projectId, 'prefabs', 'player', carPlayerPrefab());
    insert.run(projectId, 'scripts', 'nitro.py', NITRO_SCRIPT);
    insert.run(projectId, 'scripts', 'lap_counter.py', LAP_COUNTER_SCRIPT);
    seedStarterAudio(projectId, ['boost.wav', 'win.wav']);
  } else if (key === 'topdown') {
    insertSpritePack(insert, projectId, 'topdown');
    insert.run(projectId, 'prefabs', 'player', topdownPlayerPrefab(true));
    insert.run(projectId, 'prefabs', 'bullet', projectilePrefab('Plasma Orb', 'plasma_orb', [0.38, 0.38], true));
    insert.run(projectId, 'scripts', 'player.py', TOPDOWN_PLAYER_SCRIPT);
    insert.run(projectId, 'scripts', 'drone_patrol.py', TOPDOWN_DRONE_SCRIPT);
    insert.run(projectId, 'scripts', 'pickup_medkit.py', TOPDOWN_MEDKIT_SCRIPT);
    seedStarterAudio(projectId, ['laser.wav', 'hit.wav', 'pickup.wav']);
  } else if (key === 'space') {
    insertSpritePack(insert, projectId, 'space');
    insert.run(projectId, 'prefabs', 'player', spacePlayerPrefab());
    insert.run(projectId, 'prefabs', 'laser', projectilePrefab('Laser Bolt', 'laser_bolt', [0.28, 0.65], false));
    insert.run(projectId, 'scripts', 'starfighter.py', SPACE_PLAYER_SCRIPT);
    insert.run(projectId, 'scripts', 'asteroid_drift.py', SPACE_ASTEROID_SCRIPT);
    insert.run(projectId, 'scripts', 'crystal.py', SPACE_CRYSTAL_SCRIPT);
    seedStarterAudio(projectId, ['laser.wav', 'boost.wav', 'coin.wav', 'hit.wav']);
  } else {
    // blank
    insert.run(projectId, 'prefabs', 'player', topdownPlayerPrefab(false));
  }
}

module.exports = { starterScene, starterSettings, addStarterAssets, normalizeTemplate };
