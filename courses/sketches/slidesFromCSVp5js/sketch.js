// CSV SLIDES
// p5.slides (gflynn) + text_csv (mmsshh135)
//
// Step 1: upload your csv file and put its name here
//const CSV_FILE = "slides.csv";
const CSV_FILE = "Dissertation Presentation LLLS 650 Fall 2026 - Dissertation Presentation LLLS 650 Fall 2026 - slides (v5 wrapped).csv";
// Shape of the slides (width / height)
const ASPECT = 16 / 9;

let deck;

// Work out the biggest slide that fits the viewer's screen:
// as wide as the page column the canvas sits in, but never so tall that
// the slide and the buttons under it run off the bottom of the window.
function slideSize() {
  const holder = document.getElementById("canvas-container");
  const area = holder.parentElement; // .canvas-area
  const style = getComputedStyle(area);
  const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
  const padBottom = parseFloat(style.paddingBottom);

  const controls = area.querySelector(".controls");
  const below = controls ? controls.offsetHeight + parseFloat(getComputedStyle(controls).marginTop) : 0;

  const top = area.getBoundingClientRect().top + window.scrollY + parseFloat(style.paddingTop);

  const availableW = area.clientWidth - padX;
  const availableH = window.innerHeight - top - below - padBottom;

  let w = Math.min(availableW, availableH * ASPECT);
  w = Math.max(240, Math.floor(w)); // keep it usable on very small screens
  return { w: w, h: Math.floor(w / ASPECT) };
}

function setup() {
  const size = slideSize();
  let canvas = createCanvas(size.w, size.h);
  canvas.parent("canvas-container");
  canvas.id("slideCanvas");
  canvas.elt.setAttribute("aria-hidden", "true"); // screen readers use #slide-text instead

  deck = new p5.SlideDeck();
  deck.container = "canvas-container"; // keep backgrounds + sketches inside the page element
  deck.textMirror = "slide-text"; // plain-text copy of each slide for screen readers

  // More readable font, softer colours, no italics, roomier lines.
  // Delete this line to go back to Helvetica, pure black/white and italic subheadings.
  deck.accessibleStyle();

  // Optional settings (these are the defaults)
  // deck.font = "Georgia";
  // deck.showSlideNumber = false;      // page number in the bottom right corner
  // deck.marginFraction = 24;          // margin = canvas width / 24
  // deck.defaultSizes.heading = 0.13;  // fraction of canvas height
  // deck.defaultBackground = "black";

  // Step 2 (optional): register animated sketches that the csv "sketch"
  // column can ask for by name
  deck.addSketch("flowField", flowField);

  loadTable(
    CSV_FILE,
    "csv",
    "header",
    (table) => deck.fromTable(table),
    () => deck.fail("Could not load " + CSV_FILE)
  );
}

function draw() {
  deck.play();
}

// NAVIGATION
// arrows to step, number keys to jump, click the right / left half of the slide
function keyPressed() {
  if (keyCode === RIGHT_ARROW) {
    deck.next();
  } else if (keyCode === LEFT_ARROW) {
    deck.previous();
  } else if (key >= "1" && key <= "9") {
    deck.goTo(int(key));
  } else if (key === "0") {
    deck.goTo(deck.slides.length); // last slide
  } else if (key === "f" || key === "F") {
    toggleFullscreen(); // defined in index.html; Esc exits
  } else if (keyCode === ESCAPE && document.fullscreenElement) {
    document.exitFullscreen(); // browsers also do this on their own
  } else {
    return; // leave every other key to the page (scrolling, shortcuts...)
  }
  return false;
}

function mousePressed() {
  if (deck.exporting) return;
  // only clicks on the slide itself, not on the buttons or the side panel
  if (mouseX < 0 || mouseX > width || mouseY < 0 || mouseY > height) return;
  if (mouseX > width / 2) deck.next();
  else deck.previous();
}

function windowResized() {
  if (deck.exporting) return; // the pdf export puts the size back itself
  const size = slideSize();
  resizeCanvas(size.w, size.h);
  deck.resized();
}
