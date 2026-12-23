// DUSTLINE — Tactical Desert Compound Map (76m x 76m)
// Single source of truth for Three.js rendering, client physics, bot navigation, and server validation.
// Coordinate system: X = East(+) / West(-), Z = South(+) / North(-), Y = Up(+).
// Box definition: { id, x, y, z, w, h, d, material, kind? } where x,z = center, y = bottom.

export const MAP_HALF = 38;
export const MAP_SIZE = 76;

export const MAP_INFO = {
  id: 'dustline',
  name: 'Dustline II',
  subtitle: 'Desert Tactical Compound',
  halfSize: MAP_HALF,
  size: MAP_SIZE,
};

// Bomb sites (A = East-North courtyard, B = West-North walled compound)
export const BOMB_SITES = {
  A: { id: 'A', x: 23, y: 0.4, z: -17, radius: 5.8, label: 'SITE A' },
  B: { id: 'B', x: -23, y: 0.4, z: -17, radius: 5.8, label: 'SITE B' },
};

// Team spawns (5 positions per side, facing straight into the battle!)
export const SPAWNS = {
  ct: [
    { x: -3.5, y: 0, z: -30.5, yaw: Math.PI },
    { x: 0.0, y: 0, z: -32.0, yaw: Math.PI },
    { x: 3.5, y: 0, z: -30.5, yaw: Math.PI },
    { x: -1.8, y: 0, z: -28.0, yaw: Math.PI },
    { x: 1.8, y: 0, z: -28.0, yaw: Math.PI },
  ],
  t: [
    { x: -4.0, y: 0, z: 30.5, yaw: 0 },
    { x: 0.0, y: 0, z: 32.0, yaw: 0 },
    { x: 4.0, y: 0, z: 30.5, yaw: 0 },
    { x: -2.0, y: 0, z: 27.5, yaw: 0 },
    { x: 2.0, y: 0, z: 27.5, yaw: 0 },
  ],
};

// Solid world geometry (collidable & rendered)
const B = (id, x, y, z, w, h, d, material, kind = 'wall', extra = {}) => ({
  id, x, y, z, w, h, d, material, kind, ...extra,
});

export const MAP_BOXES = [
  // ================= OUTER PERIMETER WALLS =================
  B('perim_n', 0, 0, -37.5, 76, 7.5, 1.4, 'sandstone', 'wall'),
  B('perim_s', 0, 0, 37.5, 76, 7.5, 1.4, 'sandstone', 'wall'),
  B('perim_w', -37.5, 0, 0, 1.4, 7.5, 76, 'sandstone', 'wall'),
  B('perim_e', 37.5, 0, 0, 1.4, 7.5, 76, 'sandstone', 'wall'),

  // Upper decorative parapets along outer walls
  B('perim_n_cap', 0, 7.5, -37.5, 76, 0.55, 1.85, 'trim', 'trim'),
  B('perim_s_cap', 0, 7.5, 37.5, 76, 0.55, 1.85, 'trim', 'trim'),
  B('perim_w_cap', -37.5, 7.5, 0, 1.85, 0.55, 76, 'trim', 'trim'),
  B('perim_e_cap', 37.5, 7.5, 0, 1.85, 0.55, 76, 'trim', 'trim'),

  // ================= MID CORRIDOR DIVIDING WALLS =================
  // East Mid wall (separates Mid from Long A) — gaps at North (z:-26..-18), Catwalk (z:-4..4), South (z:18..28)
  B('mid_e_north', 9.5, 0, -14.0, 2.0, 5.4, 10.5, 'stucco', 'wall'),
  B('mid_e_mid', 9.5, 0, 9.5, 2.0, 5.4, 13.0, 'stucco', 'wall'),
  // Mid Archway lintel over Catwalk gap (z:-8.75..3.0 is wide open passage? Wait check exact coordinates!)
  // mid_e_north covers z: -19.25..-8.75. mid_e_mid covers z: 3.0..16.0. Open gap z: -8.75..3.0 (11.75m wide!)
  // Narrow slightly with pillars for tactical cover + arch
  B('mid_e_pillar1', 9.5, 0, -7.8, 2.4, 5.6, 1.4, 'sandstone', 'pillar'),
  B('mid_e_pillar2', 9.5, 0, 2.1, 2.4, 5.6, 1.4, 'sandstone', 'pillar'),
  B('mid_e_arch', 9.5, 4.1, -2.85, 2.3, 1.5, 11.2, 'sandstone', 'arch'),

  // West Mid wall (separates Mid from B Tunnels)
  // mid_w_north covers z: -19.25..-8.75. mid_w_mid covers z: 3.0..16.0.
  B('mid_w_north', -9.5, 0, -14.0, 2.0, 5.4, 10.5, 'stucco', 'wall'),
  B('mid_w_mid', -9.5, 0, 9.5, 2.0, 5.4, 13.0, 'stucco', 'wall'),
  B('mid_w_pillar1', -9.5, 0, -7.8, 2.4, 5.6, 1.4, 'sandstone', 'pillar'),
  B('mid_w_pillar2', -9.5, 0, 2.1, 2.4, 5.6, 1.4, 'sandstone', 'pillar'),
  B('mid_w_arch', -9.5, 4.1, -2.85, 2.3, 1.5, 11.2, 'sandstone', 'arch'),

  // ================= MID DOUBLE DOORS (Iconic Sniper Duel!) =================
  // Leaves a ~2.3m center gap at x: -1.15..1.15 for awesome Mid peeking
  B('mid_door_wall_w', -5.9, 0, -2.5, 5.6, 5.0, 1.2, 'sandstone', 'wall'),
  B('mid_door_wall_e', 5.9, 0, -2.5, 5.6, 5.0, 1.2, 'sandstone', 'wall'),
  B('mid_door_w', -2.35, 0, -2.5, 1.65, 3.8, 0.28, 'metalDoor', 'door'),
  B('mid_door_e', 2.35, 0, -2.5, 1.65, 3.8, 0.28, 'metalDoor', 'door'),
  B('mid_door_top', 0, 3.8, -2.5, 6.4, 1.4, 1.35, 'sandstone', 'arch'),

  // Mid cover crates & low walls
  B('mid_crate_s1', -3.6, 0, 11.5, 2.0, 1.65, 2.0, 'crate', 'crate'),
  B('mid_crate_s2', -1.8, 0, 12.1, 1.4, 1.1, 1.4, 'crate', 'crate'),
  B('mid_crate_n1', 3.4, 0, -14.5, 2.2, 1.6, 2.2, 'crate', 'crate'),
  B('mid_crate_n2', 3.8, 1.6, -14.8, 1.25, 1.15, 1.25, 'crate', 'crate'),
  B('mid_palm_planter', 0, 0, 21.0, 3.2, 0.65, 3.2, 'concrete', 'planter'),

  // ================= CT SPAWN COVER & ARCHES =================
  B('ct_wall_l', -11.5, 0, -28.0, 4.5, 4.6, 1.6, 'stucco', 'wall'),
  B('ct_wall_r', 11.5, 0, -28.0, 4.5, 4.6, 1.6, 'stucco', 'wall'),
  B('ct_crate_c', 0, 0, -22.5, 2.6, 1.35, 1.6, 'crate', 'crate'),
  B('ct_sandbag_l', -5.4, 0, -24.5, 2.4, 1.0, 0.9, 'sandbag', 'cover'),
  B('ct_sandbag_r', 5.4, 0, -24.5, 2.4, 1.0, 0.9, 'sandbag', 'cover'),

  // ================= T SPAWN COVER & TERRACE =================
  B('t_wall_l', -12.0, 0, 26.5, 5.2, 4.8, 1.6, 'sandstone', 'wall'),
  B('t_wall_r', 12.0, 0, 26.5, 5.2, 4.8, 1.6, 'sandstone', 'wall'),
  B('t_crate_1', -5.0, 0, 22.8, 2.1, 1.5, 1.8, 'crate', 'crate'),
  B('t_crate_2', 5.0, 0, 22.8, 2.1, 1.5, 1.8, 'crate', 'crate'),

  // ================= BOMB SITE A (East-North) =================
  // Raised concrete platform (step-up friendly with ramp!)
  B('a_plat', 23.0, 0, -17.0, 12.4, 0.4, 12.4, 'concrete', 'platform'),
  // Ramp from South (Long A)
  B('a_ramp_s1', 23.0, 0, -10.3, 5.0, 0.2, 1.1, 'concrete', 'step'),
  // Ramp from West (Catwalk / Mid)
  B('a_ramp_w1', 16.3, 0, -17.0, 1.1, 0.2, 4.6, 'concrete', 'step'),
  // Site A iconic crate stack (plant cover)
  B('a_crate_main1', 22.5, 0.4, -17.5, 2.1, 1.65, 2.1, 'crate', 'crate'),
  B('a_crate_main2', 24.4, 0.4, -17.5, 1.65, 1.65, 1.65, 'crate', 'crate'),
  B('a_crate_top', 22.7, 2.05, -17.5, 1.45, 1.4, 1.45, 'crate', 'crate'),
  B('a_crate_front', 19.6, 0.4, -13.2, 1.6, 1.25, 1.6, 'crate', 'crate'),
  B('a_crate_back', 26.8, 0.4, -21.2, 1.8, 1.5, 1.8, 'crate', 'crate'),
  // Site A low concrete parapet along north edge
  B('a_goose_wall', 28.5, 0.4, -22.5, 1.4, 1.35, 3.0, 'stucco', 'cover'),
  // Site A overhang canopy pillars + roof
  B('a_canopy_p1', 17.5, 0.4, -22.5, 0.45, 3.9, 0.45, 'rust', 'pillar'),
  B('a_canopy_p2', 28.5, 0.4, -11.5, 0.45, 3.9, 0.45, 'rust', 'pillar'),
  B('a_canopy_p3', 28.5, 0.4, -22.5, 0.45, 3.9, 0.45, 'rust', 'pillar'),
  B('a_canopy_roof', 26.2, 4.2, -19.8, 6.2, 0.25, 6.2, 'corrugated', 'roof'),

  // Long A corridor walls & cover
  B('long_a_house', 20.8, 0, 8.2, 6.4, 5.6, 7.6, 'stucco', 'building'),
  B('long_a_house_cap', 20.8, 5.6, 8.2, 6.9, 0.45, 8.1, 'trim', 'trim'),
  B('long_a_crate_1', 31.6, 0, 4.5, 2.0, 1.45, 2.0, 'crate', 'crate'),
  B('long_a_crate_2', 30.8, 0, -2.5, 1.9, 1.4, 1.9, 'crate', 'crate'),
  B('long_a_pit_wall', 32.0, 0, 17.5, 6.5, 1.25, 1.2, 'sandstone', 'cover'),
  // Long A parked tactical truck (built with solid base + cab boxes)
  B('truck_bed', 29.8, 0, 11.2, 2.6, 1.5, 4.2, 'oliveMetal', 'vehicle'),
  B('truck_cab', 29.8, 1.5, 9.8, 2.4, 1.0, 1.9, 'oliveMetal', 'vehicle'),
  B('truck_canvas', 29.8, 1.5, 12.1, 2.45, 1.15, 2.4, 'canvas', 'vehicle'),

  // East North corner building framing Site A
  B('a_corner_bldg', 33.4, 0, -32.2, 6.8, 6.2, 6.8, 'stucco', 'building'),
  B('a_corner_cap', 33.4, 6.2, -32.2, 7.3, 0.45, 7.3, 'trim', 'trim'),
  // East South corner building framing T Long A
  B('t_east_bldg', 33.0, 0, 31.8, 7.2, 5.8, 7.8, 'sandstone', 'building'),
  B('t_east_cap', 33.0, 5.8, 31.8, 7.7, 0.45, 8.3, 'trim', 'trim'),

  // ================= BOMB SITE B (West-North) =================
  // Raised concrete platform
  B('b_plat', -23.0, 0, -17.0, 12.4, 0.4, 12.4, 'concrete', 'platform'),
  // Ramp from South (B Tunnel exit)
  B('b_ramp_s1', -23.0, 0, -10.3, 5.0, 0.2, 1.1, 'concrete', 'step'),
  // Ramp from East (Mid Window / B Door)
  B('b_ramp_e1', -16.3, 0, -17.0, 1.1, 0.2, 4.6, 'concrete', 'step'),

  // Site B iconic double-stack wooden crates & sandbags
  B('b_crate_c1', -23.0, 0.4, -17.0, 2.2, 1.6, 2.2, 'crate', 'crate'),
  B('b_crate_c2', -23.0, 2.0, -17.0, 1.35, 1.25, 1.35, 'crate', 'crate'),
  B('b_crate_w', -27.2, 0.4, -19.5, 2.0, 1.5, 2.0, 'crate', 'crate'),
  B('b_crate_n', -20.5, 0.4, -21.8, 2.2, 1.25, 1.5, 'crate', 'crate'),
  B('b_sandbag_s', -19.2, 0.4, -12.6, 2.8, 1.0, 0.9, 'sandbag', 'cover'),
  // B sniper platform in NW corner
  B('b_plat_nw', -33.2, 0, -25.5, 5.4, 1.3, 5.4, 'concrete', 'platform'),
  B('b_plat_nw_step', -30.0, 0, -25.5, 1.2, 0.65, 2.4, 'concrete', 'step'),
  B('b_plat_nw_crate', -33.2, 1.3, -25.2, 1.6, 1.2, 1.6, 'crate', 'crate'),

  // B Tunnels (iconic dark atmospheric covered tunnel on SW connecting T Spawn -> Site B)
  B('b_tun_wall_e', -17.6, 0, 9.5, 1.6, 4.6, 17.5, 'concrete', 'wall'),
  B('b_tun_wall_w', -31.8, 0, 9.5, 1.6, 4.6, 17.5, 'concrete', 'wall'),
  B('b_tun_roof', -24.7, 4.3, 10.5, 15.8, 0.65, 15.2, 'concrete', 'roof'),
  // Tunnel center pillars for cover
  B('b_tun_pil1', -24.7, 0, 12.2, 1.8, 4.3, 1.8, 'concrete', 'pillar'),
  B('b_tun_pil2', -24.7, 0, 4.8, 1.8, 4.3, 1.8, 'concrete', 'pillar'),
  B('b_tun_crate', -21.5, 0, 8.2, 1.7, 1.35, 1.7, 'crate', 'crate'),

  // B outer framing wall separating Tunnels exit from West edge
  B('b_bldg_nw', -33.2, 0, -32.8, 7.0, 6.4, 6.4, 'stucco', 'building'),
  B('b_bldg_nw_cap', -33.2, 6.4, -32.8, 7.5, 0.45, 6.9, 'trim', 'trim'),
  B('b_bldg_sw', -33.0, 0, 31.8, 7.2, 5.8, 7.8, 'sandstone', 'building'),
  B('b_bldg_sw_cap', -33.0, 5.8, 31.8, 7.7, 0.45, 8.3, 'trim', 'trim'),

  // Decorative oil barrels (collidable cover cylinders approximated as crisp boxes)
  B('barrel_a1', 18.0, 0.4, -20.5, 0.72, 1.05, 0.72, 'barrelRed', 'barrel'),
  B('barrel_a2', 18.85, 0.4, -20.8, 0.72, 1.05, 0.72, 'barrelBlue', 'barrel'),
  B('barrel_b1', -27.2, 0.4, -12.6, 0.72, 1.05, 0.72, 'barrelRed', 'barrel'),
  B('barrel_b2', -26.35, 0.4, -12.2, 0.72, 1.05, 0.72, 'barrelRed', 'barrel'),
  B('barrel_mid', 6.8, 0, 15.8, 0.72, 1.05, 0.72, 'barrelBlue', 'barrel'),
  B('barrel_t', -10.8, 0, 17.8, 0.72, 1.05, 0.72, 'barrelRed', 'barrel'),
];

// Decorative non-colliding landmarks (trees, lamps, wires, dishes, awnings)
export const MAP_PROPS = [
  { type: 'palm', x: 0, y: 0.65, z: 21.0, scale: 1.15 },
  { type: 'palm', x: 14.5, y: 0, z: 29.0, scale: 1.0 },
  { type: 'palm', x: -14.5, y: 0, z: 29.0, scale: 0.95 },
  { type: 'palm', x: 33.0, y: 0, z: -6.0, scale: 1.05 },
  { type: 'palm', x: -14.0, y: 0, z: -32.0, scale: 1.1 },
  { type: 'tunnelLight', x: -21.2, y: 4.15, z: 14.5 },
  { type: 'tunnelLight', x: -28.0, y: 4.15, z: 6.5 },
  { type: 'tunnelLight', x: -21.2, y: 4.15, z: 4.5 },
  { type: 'dish', x: 20.8, y: 6.05, z: 8.2, yaw: -0.7 },
  { type: 'dish', x: 33.4, y: 6.65, z: -32.2, yaw: 0.4 },
  { type: 'dish', x: -33.2, y: 6.85, z: -32.8, yaw: -2.2 },
  { type: 'awning', x: 9.5, y: 3.6, z: 12.0, w: 3.0, d: 5.5, color: 0x9b2c2c, dir: 'east' },
  { type: 'awning', x: -9.5, y: 3.6, z: 12.0, w: 3.0, d: 5.5, color: 0x1e4e68, dir: 'west' },
  { type: 'awning', x: 17.6, y: 3.4, z: 8.2, w: 1.6, d: 6.0, color: 0xb7791f, dir: 'west' },
  { type: 'banner', x: 23.0, y: 0.42, z: -17.0, label: 'A' },
  { type: 'banner', x: -23.0, y: 0.42, z: -17.0, label: 'B' },
  { type: 'sign', x: 9.5, y: 4.85, z: -2.85, text: 'A  →', yaw: -Math.PI / 2 },
  { type: 'sign', x: -9.5, y: 4.85, z: -2.85, text: '←  B', yaw: Math.PI / 2 },
];

// Bot navigation waypoint graph — every link is unobstructed & walkable!
export const WAYPOINTS = [
  { id: 'ct_spawn', x: 0, z: -30.0, neighbors: ['ct_a', 'ct_b'] },
  { id: 'ct_mid', x: 0, z: -19.5, neighbors: ['mid_n', 'ct_a', 'ct_b'] },
  { id: 'ct_a', x: 13.0, z: -24.5, neighbors: ['ct_spawn', 'ct_mid', 'a_site', 'a_west'] },
  { id: 'ct_b', x: -13.0, z: -24.5, neighbors: ['ct_spawn', 'ct_mid', 'b_site', 'b_east'] },

  { id: 'a_site', x: 20.5, z: -15.8, neighbors: ['ct_a', 'a_west', 'a_long_n', 'a_back'] },
  { id: 'a_back', x: 26.8, z: -13.0, neighbors: ['a_site', 'a_long_n'] },
  { id: 'a_west', x: 13.5, z: -17.0, neighbors: ['a_site', 'ct_a', 'cat_a'] },
  { id: 'a_long_n', x: 23.5, z: -5.5, neighbors: ['a_site', 'a_back', 'a_long_m', 'cat_a'] },
  { id: 'a_long_m', x: 26.8, z: 6.5, neighbors: ['a_long_n', 'a_long_s'] },
  { id: 'a_long_s', x: 25.5, z: 21.5, neighbors: ['a_long_m', 't_east'] },

  { id: 'cat_a', x: 13.2, z: -2.8, neighbors: ['mid_n', 'mid_s', 'a_long_n', 'a_west'] },
  { id: 'mid_n', x: -0.2, z: -11.5, neighbors: ['ct_mid', 'mid_door', 'cat_a', 'tun_mid'] },
  { id: 'mid_door', x: 0.0, z: -2.5, neighbors: ['mid_n', 'mid_s'] },
  { id: 'mid_s', x: 0.8, z: 7.5, neighbors: ['mid_door', 'mid_t', 'cat_a', 'tun_mid'] },
  { id: 'mid_t', x: 0.0, z: 17.5, neighbors: ['mid_s', 't_east', 't_west', 't_spawn'] },

  { id: 'b_site', x: -20.5, z: -15.8, neighbors: ['ct_b', 'b_east', 'b_south'] },
  { id: 'b_east', x: -13.5, z: -17.0, neighbors: ['b_site', 'ct_b', 'tun_mid'] },
  { id: 'b_west', x: -30.2, z: -15.5, neighbors: ['b_south'] },
  { id: 'b_south', x: -23.0, z: -5.0, neighbors: ['b_site', 'b_west', 'b_tun_n', 'tun_mid'] },
  { id: 'b_tun_n', x: -28.0, z: -1.6, neighbors: ['b_south', 'b_tun_m', 'tun_mid'] },
  { id: 'b_tun_m', x: -28.0, z: 9.0, neighbors: ['b_tun_n', 'b_tun_s'] },
  { id: 'b_tun_s', x: -24.5, z: 21.0, neighbors: ['b_tun_m', 't_west'] },
  { id: 'tun_mid', x: -13.2, z: -2.8, neighbors: ['mid_n', 'mid_s', 'b_east', 'b_south', 'b_tun_n'] },

  { id: 't_east', x: 14.0, z: 22.0, neighbors: ['mid_t', 't_spawn', 'a_long_s'] },
  { id: 't_west', x: -14.0, z: 22.0, neighbors: ['mid_t', 't_spawn', 'b_tun_s'] },
  { id: 't_spawn', x: 0, z: 29.5, neighbors: ['mid_t', 't_east', 't_west'] },
];

// Fast precomputed AABBs
export const COLLIDERS = MAP_BOXES.map((b) => ({
  id: b.id,
  minX: b.x - b.w / 2,
  maxX: b.x + b.w / 2,
  minY: b.y,
  maxY: b.y + b.h,
  minZ: b.z - b.d / 2,
  maxZ: b.z + b.d / 2,
  kind: b.kind,
  material: b.material,
}));

// Raycast against all solid world colliders (slab method)
export function raycastWorld(ox, oy, oz, dx, dy, dz, maxDist = 220) {
  let closestT = maxDist;
  let hitBox = null;
  let hitNx = 0;
  let hitNy = 0;
  let hitNz = 0;

  // Floor plane y = 0
  if (dy < -1e-6 && oy >= 0) {
    const t = -oy / dy;
    if (t > 0.001 && t < closestT) {
      const hx = ox + dx * t;
      const hz = oz + dz * t;
      if (Math.abs(hx) <= MAP_HALF + 2 && Math.abs(hz) <= MAP_HALF + 2) {
        closestT = t;
        hitBox = { id: 'ground', material: 'sand', kind: 'floor' };
        hitNx = 0;
        hitNy = 1;
        hitNz = 0;
      }
    }
  }

  for (let i = 0; i < COLLIDERS.length; i++) {
    const c = COLLIDERS[i];
    let tmin = 0.001;
    let tmax = closestT;
    let nx = 0, ny = 0, nz = 0;

    // X slab
    if (Math.abs(dx) < 1e-8) {
      if (ox < c.minX || ox > c.maxX) continue;
    } else {
      const inv = 1 / dx;
      let t1 = (c.minX - ox) * inv;
      let t2 = (c.maxX - ox) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1; t1 = t2; t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) { tmin = t1; nx = sign; ny = 0; nz = 0; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    // Y slab
    if (Math.abs(dy) < 1e-8) {
      if (oy < c.minY || oy > c.maxY) continue;
    } else {
      const inv = 1 / dy;
      let t1 = (c.minY - oy) * inv;
      let t2 = (c.maxY - oy) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1; t1 = t2; t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = sign; nz = 0; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    // Z slab
    if (Math.abs(dz) < 1e-8) {
      if (oz < c.minZ || oz > c.maxZ) continue;
    } else {
      const inv = 1 / dz;
      let t1 = (c.minZ - oz) * inv;
      let t2 = (c.maxZ - oz) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1; t1 = t2; t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) { tmin = t1; nx = 0; ny = 0; nz = sign; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) continue;
    }

    if (tmin < closestT && tmin >= 0.001) {
      closestT = tmin;
      hitBox = c;
      hitNx = nx;
      hitNy = ny;
      hitNz = nz;
    }
  }

  if (!hitBox) return null;
  return {
    distance: closestT,
    x: ox + dx * closestT,
    y: oy + dy * closestT,
    z: oz + dz * closestT,
    nx: hitNx,
    ny: hitNy,
    nz: hitNz,
    box: hitBox,
  };
}

export function hasLineOfSight(ax, ay, az, bx, by, bz) {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) return true;
  const hit = raycastWorld(ax, ay, az, dx / dist, dy / dist, dz / dist, dist - 0.15);
  return hit === null;
}

// Smooth cylinder vs AABB resolution with step-up & ground detection
export function resolvePlayerPhysics(pos, vel, radius, height, stepHeight = 0.55) {
  let grounded = false;

  // Ground floor
  if (pos.y <= 0) {
    pos.y = 0;
    if (vel.y < 0) vel.y = 0;
    grounded = true;
  }

  // Two passes for crisp corner sliding
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < COLLIDERS.length; i++) {
      const c = COLLIDERS[i];
      // Vertical overlap check
      if (pos.y + height <= c.minY + 0.02 || pos.y >= c.maxY - 0.001) continue;

      const closestX = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq >= radius * radius) continue;

      // Step up onto platforms/steps/low cover
      const topDelta = c.maxY - pos.y;
      if (topDelta > 0 && topDelta <= stepHeight && vel.y <= 2.5) {
        pos.y = c.maxY;
        if (vel.y < 0) vel.y = 0;
        grounded = true;
        continue;
      }

      // Ceiling bump
      if (pos.y < c.minY && pos.y + height > c.minY && vel.y > 0) {
        const penetrationY = pos.y + height - c.minY;
        if (penetrationY < 0.45) {
          pos.y = c.minY - height;
          vel.y = 0;
          continue;
        }
      }

      // Horizontal push out
      if (distSq > 1e-6) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
      } else {
        // Inside AABB: push along shallowest axis
        const penL = pos.x - c.minX;
        const penR = c.maxX - pos.x;
        const penB = pos.z - c.minZ;
        const penF = c.maxZ - pos.z;
        const minPen = Math.min(penL, penR, penB, penF);
        if (minPen === penL) pos.x = c.minX - radius;
        else if (minPen === penR) pos.x = c.maxX + radius;
        else if (minPen === penB) pos.z = c.minZ - radius;
        else pos.z = c.maxZ + radius;
      }
    }
  }

  // Stand-on-top check so stepping slightly past edge stays smooth
  if (!grounded && vel.y <= 0.1) {
    for (let i = 0; i < COLLIDERS.length; i++) {
      const c = COLLIDERS[i];
      if (pos.y >= c.maxY - 0.08 && pos.y <= c.maxY + 0.08) {
        if (
          pos.x + radius * 0.7 > c.minX &&
          pos.x - radius * 0.7 < c.maxX &&
          pos.z + radius * 0.7 > c.minZ &&
          pos.z - radius * 0.7 < c.maxZ
        ) {
          pos.y = c.maxY;
          vel.y = 0;
          grounded = true;
          break;
        }
      }
    }
  }

  // Clamp inside outer walls
  const lim = MAP_HALF - 0.8;
  pos.x = Math.max(-lim, Math.min(lim, pos.x));
  pos.z = Math.max(-lim, Math.min(lim, pos.z));

  return grounded;
}

export function getGroundHeightAt(x, z, fromY = 10) {
  let maxY = 0;
  for (let i = 0; i < COLLIDERS.length; i++) {
    const c = COLLIDERS[i];
    if (c.maxY <= fromY + 0.6 && x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) {
      if (c.maxY > maxY) maxY = c.maxY;
    }
  }
  return maxY;
}
