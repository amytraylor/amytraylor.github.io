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
  this.showSlideNumber = true; // "3 / 12" in the bottom right corner
  this.textColors = { onDark: "white", onLight: "black" };
  this.subheadingItalic = true;
  this.subheadingAlpha = 160; // 0-255, how strong subheadings are next to headings

  // ACCESSIBILITY
  // id of a page element that gets a plain-text copy of the current slide,
  // so screen readers can read what is drawn on the canvas
  this.textMirror = null;
  // viewers who ask their device for reduced motion get no animated sketches
  this.respectReducedMotion = true;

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
  this.mirrored = -1;
  this.exporting = false;
};

// One call that swaps the look for more readable choices. Each line can
// also be set on its own in sketch.js.
p5.SlideDeck.prototype.accessibleStyle = function () {
  // Atkinson Hyperlegible: letterforms drawn to be told apart (I l 1, O 0)
  const family = "Atkinson Hyperlegible";
  const fallback = "Verdana, Tahoma, Arial, sans-serif";
  this.font = '"' + family + '", ' + fallback;
  if (document.fonts && document.fonts.load) {
    // measure again once the web font has arrived
    Promise.all([
      document.fonts.load('400 20px "' + family + '"'),
      document.fonts.load('700 20px "' + family + '"'),
    ]).then(() => { this.layouts = {}; }, () => {});
  }
  // off-white on near-black (and the reverse) instead of pure white on
  // pure black: still far above contrast requirements, with less glare
  this.textColors = { onDark: "#f5f2ea", onLight: "#1c1c1c" };
  this.defaultBackground = "#1c1c1c";
  // italics are harder to read; keep subheadings upright and stronger
  this.subheadingItalic = false;
  this.subheadingAlpha = 215;
  // roomier lines, and a higher floor for shrunken text
  this.lineSpacing.bullet = 1.4;
  this.lineSpacing.paragraph = 1.5;
  this.minTextSize = 14;
};

// WCAG relative luminance and contrast ratio of two p5 colours
function luminanceOf(c) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(red(c)) + 0.7152 * f(green(c)) + 0.0722 * f(blue(c));
}
function contrastRatio(a, b) {
  const la = luminanceOf(a), lb = luminanceOf(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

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

p5.SlideDeck.prototype.styleOf = function (type) {
  if (type === "heading") return "bold";
  if (type === "subheading" && this.subheadingItalic) return "italic";
  return "normal";
};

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

  // the floor for shrunken text; lower on very small canvases (phones) so a
  // full slide can still fit rather than run off the bottom
  const floor = Math.min(this.minTextSize, height * 0.035);

  let scale = 1; // shared by every block on the slide
  let placed, total;

  for (let attempt = 0; attempt < 60; attempt++) {
    placed = [];
    total = 0;

    for (let i = 0; i < slide.blocks.length; i++) {
      const block = slide.blocks[i];
      const prev = slide.blocks[i - 1];
      textStyle(this.styleOf(block.type));

      let size = Math.max(floor, this.baseSize(block, area) * scale);
      const isHead = block.type === "heading" || block.type === "subheading";
      const indent = block.type === "bullet" ? size * 1.1 : 0;

      // headings: compare the string length to the area width and shrink
      // (down to 60%) to keep them on one line before wrapping
      if (isHead) {
        textSize(size);
        const longest = Math.max(...block.text.split("\n").map((l) => textWidth(l)));
        if (longest > area.w) {
          size = Math.max(floor, size * Math.max(0.6, area.w / longest));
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
  const light = this.textColors.onDark, dark = this.textColors.onLight;
  this.textColor = contrastRatio(bg, color(light)) >= contrastRatio(bg, color(dark)) ? light : dark;
  this.backgroundHex = bg.toString("#rrggbb");
  this.stage().style.background = this.backgroundHex;

  if (this.needsSketch) this.startSketch(slide);
  if (this.mirrored !== this.current && !this.exporting) this.updateTextMirror(slide);

  if (!(this.current in this.layouts)) {
    this.layouts[this.current] = this.measure(slide);
  }
  const layout = this.layouts[this.current];
  const area = layout.area;

  textAlign(LEFT, TOP);
  for (const p of layout.placed) {
    const c = color(this.textColor);
    if (p.block.type === "subheading") c.setAlpha(this.subheadingAlpha);
    fill(c);
    textStyle(this.styleOf(p.block.type));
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
    c.setAlpha(200);
    fill(c);
    textStyle(NORMAL);
    textAlign(RIGHT, BOTTOM);
    textSize(Math.max(12, area.margin * 0.38));
    text(this.current + 1 + " / " + this.slides.length, width - area.margin * 0.4, height - area.margin * 0.25);
  }
};

p5.SlideDeck.prototype.startSketch = function (slide) {
  if (this.active) this.active.remove(); // clear the previous sketch
  this.active = null;
  this.needsSketch = false;
  if (!slide.sketch) return;
  if (this.respectReducedMotion && window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!(slide.sketch in this.sketches)) {
    console.warn('No sketch called "' + slide.sketch + '" has been added to the deck.');
    return;
  }
  const parent = this.container || "sketchLayer";
  this.active = new p5(this.sketches[slide.sketch], document.getElementById(parent) ? parent : undefined);
};

// a plain-text copy of the slide for screen readers
p5.SlideDeck.prototype.updateTextMirror = function (slide) {
  this.mirrored = this.current;
  const el = this.textMirror && document.getElementById(this.textMirror);
  if (!el) return;
  el.textContent = "";
  const add = (parent, tag, words) => {
    const node = document.createElement(tag);
    node.textContent = words;
    parent.appendChild(node);
    return node;
  };
  add(el, "p", "Slide " + (this.current + 1) + " of " + this.slides.length);
  let list = null;
  for (const block of slide.blocks) {
    if (block.type === "bullet") {
      list = list || add(el, "ul", "");
      add(list, "li", block.text);
      continue;
    }
    list = null;
    add(el, block.type === "heading" ? "h2" : block.type === "subheading" ? "h3" : "p", block.text);
  }
};

// ---------------------------------------------------------------------------
// SAVING
// ---------------------------------------------------------------------------

// background + sketch + text flattened onto one canvas
// (saveCanvas() alone would save the text on a transparent background)
p5.SlideDeck.prototype.flatten = function () {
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
  return out;
};

// save the current slide as a png
p5.SlideDeck.prototype.saveImage = function (name) {
  if (this.slides.length === 0) return;
  const link = document.createElement("a");
  link.download = (name || "slide") + "-" + (this.current + 1) + ".png";
  link.href = this.flatten().toDataURL("image/png");
  link.click();
};

// save every slide into one pdf, one slide per page (needs the jsPDF library).
// Each slide is redrawn at 1920 pixels wide so the pdf looks the same whatever
// screen it was saved from. The words are also written invisibly over the
// picture, so the pdf can be searched, copied from and read aloud.
// onProgress(slideNumber, total) is optional.
p5.SlideDeck.prototype.savePDF = async function (name, onProgress) {
  if (this.exporting || this.slides.length === 0) return false;
  const jsPDF = window.jspdf && window.jspdf.jsPDF;
  if (!jsPDF) {
    console.error("savePDF needs jsPDF: add its script tag to index.html");
    return false;
  }
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const main = drawingContext.canvas;
  const keep = { w: width, h: height, density: pixelDensity(), slide: this.current };
  const W = 1920, H = Math.round((1920 * height) / width);
  const shrinkOnScreen = (canvas) => {
    canvas.style.width = keep.w + "px";
    canvas.style.height = keep.h + "px";
  };

  this.exporting = true;
  noLoop();
  try {
    pixelDensity(1);
    resizeCanvas(W, H);
    shrinkOnScreen(main); // big canvas, same size on the page
    this.layouts = {};

    // pdf page: 13.33in wide, like a widescreen slide
    const k = 960 / W;
    const page = [W * k, H * k];
    const orientation = W >= H ? "landscape" : "portrait";
    const pdf = new jsPDF({ orientation: orientation, unit: "pt", format: page, compress: true });

    for (let i = 0; i < this.slides.length; i++) {
      this.current = i;
      this.needsSketch = true;
      this.play();
      if (this.active) {
        // let an animated background draw for a moment before the snapshot
        await wait(50);
        if (this.active.canvas) shrinkOnScreen(this.active.canvas);
        await wait(1500);
      } else {
        await wait(0);
      }

      if (i > 0) pdf.addPage(page, orientation);
      pdf.addImage(this.flatten().toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, page[0], page[1]);

      const layout = this.layouts[i];
      for (const p of layout.placed) {
        pdf.setFont("helvetica", this.styleOf(p.block.type));
        pdf.setFontSize(p.size * k);
        let y = layout.top + p.y + (p.leading - p.size) / 2;
        for (const line of p.lines) {
          pdf.text(line, (layout.area.x + p.indent) * k, y * k, { baseline: "top", renderingMode: "invisible" });
          y += p.leading;
        }
      }
      if (onProgress) onProgress(i + 1, this.slides.length);
    }
    pdf.save((name || "slides") + ".pdf");
  } finally {
    // put the canvas back the way the viewer had it
    pixelDensity(keep.density);
    resizeCanvas(keep.w, keep.h);
    this.current = keep.slide;
    this.resized();
    this.exporting = false;
    loop();
  }
  return true;
};

// ---------------------------------------------------------------------------
// SLIDE NAVIGATION
// ---------------------------------------------------------------------------

p5.SlideDeck.prototype.goTo = function (slideNumber) {
  // slideNumber counts from 1, in presentation order
  const i = slideNumber - 1;
  if (this.exporting || i < 0 || i >= this.slides.length || i === this.current) return;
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
