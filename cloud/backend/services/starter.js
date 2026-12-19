const fs = require('fs');
const path = require('path');
const db = require('../db');
const { uploadsDir } = require('../config');

const DIR = path.join(__dirname, '..', 'templates', 'starter');
const VALID_TEMPLATES = new Set(['platformer', 'car', 'topdown', 'blank']);

function normalizeTemplate(template) {
  return VALID_TEMPLATES.has(template) ? template : 'platformer';
}

function makeWall(editorId, name, pos, size) {
  return {
    editorId,
    name,
    category: 'Environment',
    components: {
      transform: { position: pos, size, rotation: 0 },
      sprite: { objectId: 'ground_2', frameIndex: 0, layer: 'Background' },
      collider: { autoBounds: true, isTrigger: false },
      rigidbody: { bodyType: 'Static' },
    },
  };
}

function starterScene(template = 'platformer') {
  const key = normalizeTemplate(template);
  if (key === 'platformer') {
    return fs.readFileSync(path.join(DIR, 'scene.json'), 'utf8');
  }
  if (key === 'car') {
    return JSON.stringify({
      camera: { position: [0, 0], scale: 1.4, followPlayer: true, smoothness: 10 },
      entities: [
        makeWall('wall_north', 'North Wall', [0, 9], [28, 1]),
        makeWall('wall_south', 'South Wall', [0, -9], [28, 1]),
        makeWall('wall_west', 'West Wall', [-13.5, 0], [1, 17]),
        makeWall('wall_east', 'East Wall', [13.5, 0], [1, 17]),
        makeWall('center_island', 'Center Island', [0, 0], [10, 4]),
      ],
      relationships: [],
    }, null, 2);
  }
  if (key === 'topdown') {
    return JSON.stringify({
      camera: { position: [0, 0], scale: 1.2, followPlayer: true, smoothness: 10 },
      entities: [
        makeWall('wall_north', 'North Wall', [0, 7.5], [22, 1]),
        makeWall('wall_south', 'South Wall', [0, -7.5], [22, 1]),
        makeWall('wall_west', 'West Wall', [-10.5, 0], [1, 14]),
        makeWall('wall_east', 'East Wall', [10.5, 0], [1, 14]),
        makeWall('pillar_left', 'Cover Left', [-4.5, 1.5], [2, 2]),
        makeWall('pillar_right', 'Cover Right', [4.5, -1.5], [2, 2]),
      ],
      relationships: [],
    }, null, 2);
  }
  // blank
  return JSON.stringify({
    camera: { position: [0, 0], scale: 1, followPlayer: true, smoothness: 8 },
    entities: [],
    relationships: [],
  }, null, 2);
}

const NITRO_SCRIPT = `"""2D Car Racer nitro boost & live speedometer HUD.
Drive with W/S (throttle/brake), A/D (steer), and hold Space for Nitro!"""
import shawnty


class NitroBoost:
    normal_speed = 12.0
    boost_speed = 20.0

    def OnUpdate(self, entity, dt, input):
        ctrl = entity.get_controller()
        if ctrl:
            ctrl.speed = self.boost_speed if input.is_down(shawnty.KEY_SPACE) else self.normal_speed
        rb = entity.get_rigidbody()
        if rb:
            speed = rb.velocity.length()
            nitro = " [NITRO]" if input.is_down(shawnty.KEY_SPACE) else ""
            shawnty.set_hud("speed", f"Speed: {speed:.1f}{nitro}", x=24, y=24, color=(0.95, 0.9, 0.3), player=entity)
`;

function carPlayerPrefab() {
  return JSON.stringify({
    version: 1,
    prefab: {
      name: 'Player',
      category: 'Player',
      components: {
        transform: { position: [0, -4.5], size: [0.85, 1.3], rotation: 0 },
        sprite: { objectId: 'player_box', frameIndex: 0, layer: 'Player' },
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
    transform: { position: [0, 0], size: [1, 1], rotation: 0 },
    sprite: { objectId: 'player_box', frameIndex: 0, layer: 'Player' },
    collider: { autoBounds: true },
    rigidbody: { bodyType: 'Dynamic', drag: 4, useGravity: false, gravityScale: 0 },
    controller: { type: 'topdown', speed: 7 },
  };
  if (withShooter) {
    components.scripts = [{ path: 'scripts/player.py', class: 'Player' }];
  }
  return JSON.stringify({
    version: 1,
    prefab: {
      name: 'Player',
      category: 'Player',
      components,
    },
  }, null, 2);
}

// Gives a new project a ready-to-play template matching the chosen genre.
function addStarterAssets(projectId, template = 'platformer') {
  const key = normalizeTemplate(template);
  const insert = db.prepare('INSERT INTO assets_text (project_id, type, name, content) VALUES (?, ?, ?, ?)');
  const baseFiles = fs.readdirSync(path.join(DIR, 'assets'));

  if (key === 'platformer') {
    for (const file of baseFiles) {
      const [type, name] = file.split('__');
      insert.run(projectId, type, name, fs.readFileSync(path.join(DIR, 'assets', file), 'utf8'));
    }
  } else {
    // Always copy base spritesheets, animations, and objects so starter textures work out of the box
    for (const file of baseFiles) {
      const [type, name] = file.split('__');
      if (type === 'spritesheets' || type === 'animations' || type === 'objects') {
        insert.run(projectId, type, name, fs.readFileSync(path.join(DIR, 'assets', file), 'utf8'));
      }
    }
    if (key === 'car') {
      insert.run(projectId, 'prefabs', 'player', carPlayerPrefab());
      insert.run(projectId, 'scripts', 'nitro.py', NITRO_SCRIPT);
    } else if (key === 'topdown') {
      insert.run(projectId, 'prefabs', 'player', topdownPlayerPrefab(true));
      insert.run(projectId, 'prefabs', 'bullet', fs.readFileSync(path.join(DIR, 'assets', 'prefabs__bullet'), 'utf8'));
      insert.run(projectId, 'scripts', 'player.py', fs.readFileSync(path.join(DIR, 'assets', 'scripts__player.py'), 'utf8'));
    } else {
      // blank
      insert.run(projectId, 'prefabs', 'player', topdownPlayerPrefab(false));
    }
  }

  fs.cpSync(path.join(DIR, 'textures'), path.join(uploadsDir, projectId, 'textures'), { recursive: true });
}

module.exports = { starterScene, addStarterAssets, normalizeTemplate };
