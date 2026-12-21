// The sizes the physics and the picture share. Centimetres, y up, x to the viewer's right, z toward the viewer.
// The world's origin is the middle of the nozzle's opening; the cone is named by the middle of its rim.

export const NOZZLE = {
  r: 1.15,        // radius of a round opening with the same area as the star: the strand leaves this thick
  lobes: 6,       // points of the star
  bodyR: 1.9,     // the metal cap round the opening, a short cylinder the cream cannot pass through
  bodyH: 2.4,
};

export const CONE = {
  rimR: 2.8,      // outer radius at the rim
  wall: 0.22,
  height: 12,     // rim to tip
};

// where the middle of the cone's rim may be, in the world
export const REACH = {
  x: 4.5, z: 4.5,           // either way from under the nozzle
  yMin: -18, yMax: -1.2,    // the rim is always below the opening
  start: { x: 0, y: -4.5, z: 0 },
};

// a node of the strand, as the physics reports it
export const AIR = 0, SET = 1, LOST = 2;
