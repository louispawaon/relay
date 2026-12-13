const INK_WIDTH = 7;
const PADDING = 24;

export function inkBounds(pixels, width) {
  let left = width;
  let top = Infinity;
  let right = -1;
  let bottom = -1;
  for (let offset = 3; offset < pixels.length; offset += 4) {
    if (!pixels[offset]) continue;
    const pixel = (offset - 3) / 4;
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (right === -1) return null;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

export function createDrawing(canvas, changed) {
  const ink = canvas.getContext('2d');
  const strokes = [];
  let pointer = null;
  let locked = true;

  ink.fillStyle = '#141817';
  ink.strokeStyle = '#141817';
  ink.lineWidth = INK_WIDTH;
  ink.lineCap = 'round';

  function mark(from, to) {
    ink.beginPath();
    if (from.x === to.x && from.y === to.y) {
      ink.arc(from.x, from.y, INK_WIDTH / 2, 0, Math.PI * 2);
      ink.fill();
      return;
    }
    ink.moveTo(from.x, from.y);
    ink.lineTo(to.x, to.y);
    ink.stroke();
  }

  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * canvas.width / rect.width,
      y: (event.clientY - rect.top) * canvas.height / rect.height,
    };
  }

  function redraw() {
    ink.clearRect(0, 0, canvas.width, canvas.height);
    for (const stroke of strokes) {
      mark(stroke[0], stroke[0]);
      for (let index = 1; index < stroke.length; index += 1) {
        mark(stroke[index - 1], stroke[index]);
      }
    }
    changed();
  }

  function append(event) {
    const stroke = strokes.at(-1);
    const next = point(event);
    mark(stroke.at(-1), next);
    stroke.push(next);
  }

  function finish() {
    const id = pointer;
    pointer = null;
    if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (locked || pointer !== null || event.button !== 0) return;
    const start = point(event);
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
    strokes.push([start]);
    mark(start, start);
    changed();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId === pointer) append(event);
  });
  canvas.addEventListener('pointerup', (event) => {
    if (event.pointerId !== pointer) return;
    append(event);
    finish();
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, (event) => {
      if (event.pointerId === pointer) finish();
    });
  }

  return {
    get hasInk() {
      return strokes.length > 0;
    },
    lock(value) {
      locked = value;
      if (locked) finish();
      canvas.setAttribute('aria-disabled', String(locked));
    },
    undo() {
      finish();
      strokes.pop();
      redraw();
    },
    clear() {
      finish();
      strokes.length = 0;
      redraw();
    },
    async toPng(maxBytes, maxDimension) {
      const rgba = ink.getImageData(0, 0, canvas.width, canvas.height).data;
      const bounds = inkBounds(rgba, canvas.width);
      if (!bounds) throw new Error('Draw a signature before sending.');
      const width = bounds.width + PADDING * 2;
      const height = bounds.height + PADDING * 2;
      const output = document.createElement('canvas');
      let scale = Math.min(1, maxDimension / Math.max(width, height));
      while (true) {
        output.width = Math.ceil(width * scale);
        output.height = Math.ceil(height * scale);
        const context = output.getContext('2d');
        context.scale(scale, scale);
        context.drawImage(canvas, PADDING - bounds.left, PADDING - bounds.top);
        const png = await new Promise((resolve) => output.toBlob(resolve, 'image/png'));
        if (!png || !png.size) throw new Error('Could not create the signature image.');
        if (png.size <= maxBytes) return png;
        if (output.width === 1 && output.height === 1) throw new Error('The signature image is too large.');
        scale *= 0.75;
      }
    },
  };
}
