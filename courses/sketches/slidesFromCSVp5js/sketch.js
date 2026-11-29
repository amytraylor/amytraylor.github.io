// CSV SLIDES
// p5.slides (gflynn) + text_csv (mmsshh135)
//
// Step 1: upload your csv file and put its name here
const CSV_FILE = "slides.csv";

let deck;

function setup() {
  let canvas = createCanvas(windowWidth*0.8, windowHeight*0.8);
  canvas.parent('canvas-container');
  //createCanvas(windowWidth, windowHeight);

  deck = new p5.SlideDeck();

  // Optional settings (these are the defaults)
  // deck.font = "Georgia";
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
// arrows / space / click to step, number keys to jump, F for fullscreen
function keyPressed() {
  if (keyCode === RIGHT_ARROW || keyCode === DOWN_ARROW || key === " ") {
    deck.next();
  } else if (keyCode === LEFT_ARROW || keyCode === UP_ARROW) {
    deck.previous();
  } else if (key >= "1" && key <= "9") {
    deck.goTo(int(key));
  } else if (key === "0") {
    deck.goTo(deck.slides.length); // last slide
  } else if (key === "f" || key === "F") {
    fullscreen(!fullscreen());
  }
  return false;
}

function mousePressed() {
  if (mouseX > width / 2) deck.next();
  else deck.previous();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  deck.resized();
}
