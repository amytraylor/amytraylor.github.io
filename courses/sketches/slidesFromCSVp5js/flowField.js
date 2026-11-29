// Example background sketch (after perlinRect.js in p5.slides).
// Written in p5 "instance mode" so it can run behind a slide.
// Put its name in the csv "sketch" column to use it.
// deck.textColor / window size are available if you want to match the slide.
const flowField = (sketch) => {
  const cell = 20;
  const numParts = 600;
  let particles = [];
  let time = 0;

  sketch.setup = function () {
    sketch.createCanvas(sketch.windowWidth, sketch.windowHeight);
    sketch.pixelDensity(1);
    sketch.clear();
    for (let i = 0; i < numParts; i++) {
      const p = sketch.createVector(
        sketch.random(sketch.width),
        sketch.random(sketch.height)
      );
      particles.push({ pos: p, prev: p.copy(), vel: sketch.createVector(0, 0) });
    }
  };

  sketch.draw = function () {
    const c = sketch.color(deck.textColor);
    c.setAlpha(14);
    sketch.stroke(c);
    sketch.strokeWeight(1);

    for (const p of particles) {
      const angle =
        sketch.noise((p.pos.x / cell) * 0.1, (p.pos.y / cell) * 0.1, time) *
        sketch.TWO_PI * 4;
      p.vel.add(p5.Vector.fromAngle(angle));
      p.vel.limit(4);
      p.pos.add(p.vel);

      let wrapped = false;
      if (p.pos.x > sketch.width) { p.pos.x = 0; wrapped = true; }
      if (p.pos.x < 0) { p.pos.x = sketch.width; wrapped = true; }
      if (p.pos.y > sketch.height) { p.pos.y = 0; wrapped = true; }
      if (p.pos.y < 0) { p.pos.y = sketch.height; wrapped = true; }

      if (!wrapped) sketch.line(p.pos.x, p.pos.y, p.prev.x, p.prev.y);
      p.prev.set(p.pos);
    }
    time += 0.001;
  };
};
