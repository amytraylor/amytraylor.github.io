/**
 * p5.SlideDeck, csv edition
 *
 * A slide deck that is filled from a p5.Table instead of by hand.
 *
 * CSV columns (header names, any order, upper or lower case):
 *
 *   slide       slide number the row belongs to                    (required)
 *   type        heading | subheading | bullet | paragraph          (required)
 *   text        the words                                          (required)
 *   size        blank / auto  = default size for the type
 *               small | medium | large | xl = scaled default
 *               a number      = size in pixels
 *               fill          = stretch the line across the slide
 *               Whatever is asked for, the text is measured against the
 *               drawing area and shrunk if it does not fit.
 *   background  colour for the slide (name or #hex), set on any of its rows
 *   sketch      name of a sketch registered with deck.addSketch()
 *
 * @class p5.SlideDeck
 * @constructor
 */
p5.SlideDeck = function () {
  this.slides = [];
  this.current = 0; // index into this.slides
  this.message = "Loading...";

  // LOOK
  this.font = "Helvetica";
  this.marginFraction = 24; // margin = width / marginFraction
  this.defaultBackground = "black";
  this.textColor = "white"; // set per slide to contrast with the background
  this.showSlideNumber = true;

  // id of the page element that holds the canvas. Leave as null when the
  // deck fills the whole window; set it when the deck is embedded in a page,
  // so backgrounds and sketches stay inside that element.
  this.container = null;

  // DEFAULT TEXT SIZES, as a fraction of the canvas height
  this.defaultSizes = {
    heading: 0.13,
    subheading: 0.06,
    bullet: 0.05,
    paragraph: 0.042,
  };
  this.namedSizes = { small: 0.75, medium: 1, large: 1.35, xl: 1.75 };
  this.minTextSize = 9; // pixels; text is never shrunk below this
  this.lineSpacing = { heading: 1.08, subheading: 1.2, bullet: 1.25, paragraph: 1.35 };

  // internals
  this.sketches = {}; // name -> instance-mode sketch function
  this.active = null; // running background sketch
  this.layouts = {}; // cache of measured slides
  this.needsSketch = true;
  this.backgroundHex = "#000000";
};

// the element that gets the slide background and holds the sketches
p5.SlideDeck.prototype.stage = function () {
  return (this.container && document.getElementById(this.container)) || document.body;
};

// ---------------------------------------------------------------------------
// LOADING
// ---------------------------------------------------------------------------

p5.SlideDeck.prototype.fromTable = function (table) {
  // find the columns whatever their capitalisation
  const col = {};
  for (const name of table.columns) col[name.trim().toLowerCase()] = name;
  const slideCol = col.slide || col.side || col["slide number"];
  const typeCol = col.type;
  const textCol = col.text;

  if (!slideCol || !typeCol || !textCol) {
    this.fail('The csv needs columns named "slide", "type" and "text".');
    return;
  }

  const read = (r, name) => {
    if (!name) return "";
    const v = table.getString(r, name);
    return v === undefined || v === null ? "" : String(v).trim();
  };

  // group the rows by slide number, keeping the row order inside a slide
  const byNumber = {};
  for (let r = 0; r < table.getRowCount(); r++) {
    const text = read(r, textCol).replace(/\\n/g, "\n");
    const number = parseFloat(read(r, slideCol));
    if (text === "" || isNaN(number)) continue; // skip empty rows

    if (!(number in byNumber)) {
      byNumber[number] = { number: number, blocks: [], background: "", sketch: "" };
    }
    const s = byNumber[number];
    s.blocks.push({
      type: normaliseType(read(r, typeCol)),
      text: text,
      size: read(r, col.size).toLowerCase(),
    });
    s.background = read(r, col.background) || s.background;
    s.sketch = read(r, col.sketch) || s.sketch;
  }

  this.slides = Object.values(byNumber).sort((a, b) => a.number - b.number);
  this.layouts = {};
  this.current = 0;
  this.needsSketch = true;
  if (this.slides.length === 0) this.fail("No slides found in the csv.");
};

function normaliseType(t) {
  t = t.toLowerCase();
  if (t === "heading" || t === "title" || t === "h1") return "heading";
  if (t === "subheading" || t === "subtitle" || t === "h2") return "subheading";
  if (t.startsWith("bullet") || t === "list") return "bullet";
  if (t !== "paragraph" && t !== "text" && t !== "") {
    console.warn('Unknown type "' + t + '", drawing it as a paragraph.');
  }
  return "paragraph";
}

p5.SlideDeck.prototype.fail = function (message) {
  this.slides = [];
  this.message = message;
};

p5.SlideDeck.prototype.addSketch = function (name, sketchFunction) {
  this.sketches[name] = sketchFunction;
};

// ---------------------------------------------------------------------------
// MEASURING: fit the text of one slide into the drawing area
// ---------------------------------------------------------------------------

const BLOCK_STYLE = { heading: "bold", subheading: "italic", bullet: "normal", paragraph: "normal" };

p5.SlideDeck.prototype.drawingArea = function () {
  const m = width / this.marginFraction;
  return { x: m, y: m, w: width - 2 * m, h: height - 2 * m, margin: m };
};

// break a string into lines no wider than maxW at the current textSize
function wrapText(str, maxW) {
  const lines = [];
  for (const paragraph of str.split("\n")) {
    let line = "";
    for (let word of paragraph.split(/\s+/)) {
      // a single word wider than the area is broken by letter
      while (textWidth(word) > maxW && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && textWidth(word.slice(0, n)) > maxW) n--;
        if (line !== "") lines.push(line);
        lines.push(word.slice(0, n));
        line = "";
        word = word.slice(n);
      }
      const candidate = line === "" ? word : line + " " + word;
      if (textWidth(candidate) <= maxW) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

// starting size in pixels for a block, before any fitting
p5.SlideDeck.prototype.baseSize = function (block, area) {
  const standard = this.defaultSizes[block.type] * height;
  const s = block.size;
  if (s === "" || s === "auto" || s === "default") return standard;
  if (s in this.namedSizes) return standard * this.namedSizes[s];
  if (s === "fill") {
    // measure the string at a known size and scale it to the area width
    textSize(100);
    const longest = Math.max(...block.text.split("\n").map((l) => textWidth(l)));
    return Math.min((100 * area.w) / longest, area.h * 0.5);
  }
  const px = parseFloat(s);
  if (!isNaN(px) && px > 0) return px;
  console.warn('Unknown size "' + s + '", using the default.');
  return standard;
};

p5.SlideDeck.prototype.measure = function (slide) {
  const area = this.drawingArea();
  textFont(this.font);

  let scale = 1; // shared by every block on the slide
  let placed, total;

  for (let attempt = 0; attempt < 60; attempt++) {
    placed = [];
    total = 0;

    for (let i = 0; i < slide.blocks.length; i++) {
      const block = slide.blocks[i];
      const prev = slide.blocks[i - 1];
      textStyle(BLOCK_STYLE[block.type]);

      let size = Math.max(this.minTextSize, this.baseSize(block, area) * scale);
      const isHead = block.type === "heading" || block.type === "subheading";
      const indent = block.type === "bullet" ? size * 1.1 : 0;

      // headings: compare the string length to the area width and shrink
      // (down to 60%) to keep them on one line before wrapping
      if (isHead) {
        textSize(size);
        const longest = Math.max(...block.text.split("\n").map((l) => textWidth(l)));
        if (longest > area.w) {
          size = Math.max(this.minTextSize, size * Math.max(0.6, area.w / longest));
        }
      }

      textSize(size);
      const lines = wrapText(block.text, area.w - indent);
      const leading = size * this.lineSpacing[block.type];

      // space above the block
      let gap = 0;
      if (prev) {
        if (block.type === "bullet" && prev.type === "bullet") gap = size * 0.35;
        else if (block.type === "subheading" && prev.type === "heading") gap = size * 0.3;
        else gap = size * 0.8;
      }

      total += gap;
      placed.push({ block: block, lines: lines, size: size, leading: leading, indent: indent, y: total });
      total += lines.length * leading;
    }

    if (total <= area.h || scale < 0.05) break;
    scale *= Math.max(0.8, Math.min(0.97, area.h / total)); // shrink and try again
  }

  // slides with only headings are centred like a title slide
  const titleOnly = slide.blocks.every((b) => b.type === "heading" || b.type === "subheading");
  const top = titleOnly ? area.y + Math.max(0, (area.h - total) / 2) : area.y;

  return { area: area, placed: placed, top: top, scale: scale };
};

// ---------------------------------------------------------------------------
// PRESENTATION MODE
// ---------------------------------------------------------------------------

p5.SlideDeck.prototype.play = function () {
  clear(); // the canvas stays transparent so sketches can show behind it
  noStroke();
  textFont(this.font);

  if (this.slides.length === 0) {
    this.backgroundHex = "#000000";
    this.stage().style.background = this.backgroundHex;
    fill(255);
    textStyle(NORMAL);
    textAlign(CENTER, CENTER);
    textSize(Math.max(14, height / 30));
    text(this.message, width / 2, height / 2);
    return;
  }

  const slide = this.slides[this.current];

  // complementary colours for background and text
  const bg = color(slide.background || this.defaultBackground);
  const luminance = 0.299 * red(bg) + 0.587 * green(bg) + 0.114 * blue(bg);
  this.textColor = luminance > 140 ? "black" : "white";
  this.backgroundHex = bg.toString("#rrggbb");
  this.stage().style.background = this.backgroundHex;

  if (this.needsSketch) this.startSketch(slide);

  if (!(this.current in this.layouts)) {
    this.layouts[this.current] = this.measure(slide);
  }
  const layout = this.layouts[this.current];
  const area = layout.area;

  textAlign(LEFT, TOP);
  for (const p of layout.placed) {
    const c = color(this.textColor);
    if (p.block.type === "subheading") c.setAlpha(160);
    fill(c);
    textStyle(BLOCK_STYLE[p.block.type]);
    textSize(p.size);

    const pad = (p.leading - p.size) / 2;
    let y = layout.top + p.y + pad;
    if (p.block.type === "bullet") text("•", area.x + p.indent * 0.2, y);
    for (const line of p.lines) {
      text(line, area.x + p.indent, y);
      y += p.leading;
    }
  }

  if (this.showSlideNumber) {
    const c = color(this.textColor);
    c.setAlpha(110);
    fill(c);
    textStyle(NORMAL);
    textAlign(RIGHT, BOTTOM);
    textSize(Math.max(10, area.margin * 0.3));
    text(this.current + 1 + " / " + this.slides.length, width - area.margin * 0.4, height - area.margin * 0.3);
  }
};

p5.SlideDeck.prototype.startSketch = function (slide) {
  if (this.active) this.active.remove(); // clear the previous sketch
  this.active = null;
  this.needsSketch = false;
  if (!slide.sketch) return;
  if (!(slide.sketch in this.sketches)) {
    console.warn('No sketch called "' + slide.sketch + '" has been added to the deck.');
    return;
  }
  const parent = this.container || "sketchLayer";
  this.active = new p5(this.sketches[slide.sketch], document.getElementById(parent) ? parent : undefined);
};

// save the slide as a png: background + sketch + text flattened together
// (saveCanvas() alone would save the text on a transparent background)
p5.SlideDeck.prototype.saveImage = function (name) {
  const main = drawingContext.canvas;
  const out = document.createElement("canvas");
  out.width = main.width;
  out.height = main.height;
  const ctx = out.getContext("2d");
  ctx.fillStyle = this.backgroundHex;
  ctx.fillRect(0, 0, out.width, out.height);
  if (this.active && this.active.canvas) {
    ctx.drawImage(this.active.canvas, 0, 0, out.width, out.height);
  }
  ctx.drawImage(main, 0, 0);
  const link = document.createElement("a");
  link.download = (name || "slide") + "-" + (this.current + 1) + ".png";
  link.href = out.toDataURL("image/png");
  link.click();
};

// ---------------------------------------------------------------------------
// SLIDE NAVIGATION
// ---------------------------------------------------------------------------

p5.SlideDeck.prototype.goTo = function (slideNumber) {
  // slideNumber counts from 1, in presentation order
  const i = slideNumber - 1;
  if (i < 0 || i >= this.slides.length || i === this.current) return;
  this.current = i;
  this.needsSketch = true;
};

p5.SlideDeck.prototype.next = function () {
  this.goTo(this.current + 2);
};

p5.SlideDeck.prototype.previous = function () {
  this.goTo(this.current);
};

p5.SlideDeck.prototype.resized = function () {
  this.layouts = {}; // measure everything again at the new canvas size
  this.needsSketch = true;
};
