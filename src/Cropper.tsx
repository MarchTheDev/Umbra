import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { motionAllowed, spin, turnBetween } from "./motion";
import { draw, type Drawable, type PictureEdit } from "./pictures";
import { isLevel, LEVEL, matrix3d, pulled, tilting, WHOLE, type Corners, type Point, type Tilt } from "./shape";

/** Each handle moves one corner, or the two at the ends of a side. */
const HANDLES: { name: string; moves: number[]; cursor: string }[] = [
  { name: "top left corner", moves: [0], cursor: "move" },
  { name: "top edge", moves: [0, 1], cursor: "ns-resize" },
  { name: "top right corner", moves: [1], cursor: "move" },
  { name: "right edge", moves: [1, 2], cursor: "ew-resize" },
  { name: "bottom right corner", moves: [2], cursor: "move" },
  { name: "bottom edge", moves: [2, 3], cursor: "ns-resize" },
  { name: "bottom left corner", moves: [3], cursor: "move" },
  { name: "left edge", moves: [3, 0], cursor: "ew-resize" },
];
const ALL = [0, 1, 2, 3];

const centre = (corners: Corners, moves: number[]): Point => ({
  x: moves.reduce((sum, at) => sum + corners[at].x, 0) / moves.length,
  y: moves.reduce((sum, at) => sum + corners[at].y, 0) / moves.length,
});

/** WebKit on Linux leaves the depth out of a tilt when it draws without the graphics card. */
const canTilt = window.matchMedia("(-webkit-transform-3d)").matches;

/** Takes away the white around a tilted picture, so that a white page stands out from what is behind it. */
function clear(canvas: HTMLCanvasElement, tilt: Tilt) {
  const pen = canvas.getContext("2d")!;
  const { to } = tilting(tilt, canvas.width, canvas.height);
  pen.globalCompositeOperation = "destination-in";
  pen.beginPath();
  WHOLE.map(to).forEach(({ x, y }) => pen.lineTo(x * canvas.width, y * canvas.height));
  pen.fill();
}

/** Shows a picture with a frame around the part that is kept. Its corners move freely, so paper that lies askew fits too. */
export function Cropper({ picture, edit, onChange }: { picture: Drawable; edit: PictureEdit; onChange: (corners: Corners) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  /** The handle being moved, shown larger in the lens. */
  const [held, setHeld] = useState<number[] | null>(null);
  /** The frame as it is drawn. A drag moves only this, and the rest of the app hears of it at the end. */
  const [corners, setCorners] = useState(edit.corners);
  const drawn = useRef(corners);
  const show = (next: Corners) => {
    drawn.current = next;
    setCorners(next);
  };
  useEffect(() => {
    const watch = new ResizeObserver(([{ contentRect }]) => setRoom({ width: contentRect.width, height: contentRect.height }));
    watch.observe(stage.current!);
    return () => watch.disconnect();
  }, []);

  const lying = edit.turn % 180 !== 0;
  const [wide, tall] = lying ? [picture.height, picture.width] : [picture.width, picture.height];
  const scale = Math.min(room.width / wide, room.height / tall, 2);
  const [width, height] = [Math.floor(wide * scale), Math.floor(tall * scale)];
  // Only as sharp as the screen can show. A filter still takes a moment, and must not hold up its slider.
  const sharp = Math.max(400, Math.min(1600, Math.ceil((Math.max(room.width, room.height) * window.devicePixelRatio) / 200) * 200));
  const filters = useDeferredValue(edit.filters);
  const { tilt } = edit;
  const slow = useDeferredValue(tilt);
  const laid = canTilt ? LEVEL : slow;
  const canvas = useMemo(() => {
    const made = draw(picture, { turn: edit.turn, tilt: laid, corners: WHOLE, filters }, sharp);
    if (!isLevel(laid)) clear(made, laid);
    return made;
  }, [picture, edit.turn, laid, filters, sharp]);
  useLayoutEffect(() => {
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "The picture");
    place.current!.replaceChildren(canvas);
  }, [canvas]);
  // The browser tilts what is drawn already, so the sliders are followed at once.
  useLayoutEffect(() => {
    canvas.style.transform = !canTilt || isLevel(tilt) || !width ? "" : matrix3d(WHOLE.map(tilting(tilt, width, height).to) as Corners, width, height);
  }, [canvas, tilt, width, height]);
  /** Lines to compare with, for as long as the angle changes. */
  const [ruled, setRuled] = useState(false);
  const last = useRef(edit);
  useEffect(() => {
    const was = last.current;
    last.current = edit;
    // A quarter turn takes the tilt along, which is no change of the angle.
    if (was.tilt === tilt || was.turn !== edit.turn) return;
    setRuled(true);
    const timer = window.setTimeout(() => setRuled(false), 900);
    return () => window.clearTimeout(timer);
  }, [tilt]);

  // A turn or a tilt takes the frame along, and other changes from outside let it glide to its new place.
  const before = useRef({ turn: edit.turn, tilt, scale });
  useLayoutEffect(() => {
    const was = before.current;
    before.current = { turn: edit.turn, tilt, scale };
    if (was.turn !== edit.turn) {
      show(edit.corners);
      spin(box.current!, turnBetween(was.turn, edit.turn), scale / was.scale);
      return;
    }
    const from = drawn.current;
    if (from === edit.corners) return;
    if (was.tilt !== tilt || !motionAllowed()) return show(edit.corners);
    const since = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const share = Math.min(1, Math.max(0, now - since) / 240);
      const gone = 1 - (1 - share) ** 3;
      show(share < 1 ? (from.map(({ x, y }, at) => ({ x: x + (edit.corners[at].x - x) * gone, y: y + (edit.corners[at].y - y) * gone })) as Corners) : edit.corners);
      if (share < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [edit.corners, edit.turn, tilt]);
  useEffect(() => { before.current.scale = scale; }, [scale]);

  const pull = (event: PointerEvent<Element>, moves: number[]) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const from = { x: event.clientX, y: event.clientY, corners: drawn.current };
    let to = { x: event.clientX, y: event.clientY };
    let frame = 0;
    target.setPointerCapture(event.pointerId);
    if (moves !== ALL) setHeld(moves);
    const follow = () => {
      frame = 0;
      const next = pulled(from.corners, moves, (to.x - from.x) / width, (to.y - from.y) / height);
      // Past a limit the frame stays where it last was, rather than jumping back to where it began.
      if (next !== from.corners) show(next);
    };
    const move = (next: globalThis.PointerEvent) => {
      to = { x: next.clientX, y: next.clientY };
      frame ||= requestAnimationFrame(follow);
    };
    const end = () => {
      if (frame) {
        cancelAnimationFrame(frame);
        follow();
      }
      setHeld(null);
      target.removeEventListener("pointermove", move);
      target.removeEventListener("lostpointercapture", end);
      if (drawn.current !== from.corners) onChange(drawn.current);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("lostpointercapture", end);
  };
  const onKey = (event: KeyboardEvent, moves: number[]) => {
    const by = event.shiftKey ? 0.05 : 0.002;
    const step = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    setHeld(moves);
    show(pulled(drawn.current, moves, step[0], step[1]));
    onChange(drawn.current);
  };

  const points = corners.map(({ x, y }) => `${x * width},${y * height}`);
  return (
    <div className="crop-stage">
      <div ref={stage} className="crop-room">
        <div ref={box} className={`crop-picture${isLevel(tilt) ? "" : " is-tilted"}`} style={{ width, height }}>
          <div ref={place} />
          <div className={`crop-lines${ruled ? " is-shown" : ""}`} aria-hidden="true" />
          <svg className="crop-frame" width={width} height={height}>
            <path className="crop-shade" fillRule="evenodd" d={`M0 0H${width}V${height}H0ZM${points.join("L")}Z`} />
            <polygon points={points.join(" ")} onPointerDown={(event) => pull(event, ALL)} />
          </svg>
          {HANDLES.map(({ name, moves, cursor }) => {
            const { x, y } = centre(corners, moves);
            return (
              <button
                key={name}
                type="button"
                className={`crop-handle${moves.length > 1 ? " is-edge" : ""}`}
                style={{ transform: `translate(${x * width}px, ${y * height}px)`, cursor }}
                aria-label={`Move the ${name}`}
                onPointerDown={(event) => pull(event, moves)}
                onKeyDown={(event) => onKey(event, moves)}
                // Pressing another handle takes the focus from this one, and that one keeps its lens.
                onBlur={() => setHeld((now) => (now === moves ? null : now))}
              />
            );
          })}
        </div>
      </div>
      {held && <Lens picture={picture} turn={edit.turn} tilt={tilt} corners={corners} at={centre(corners, held)} width={width} height={height} />}
    </div>
  );
}

const LENS = 176;
const LARGER = 4;

/** The place under a handle, larger, in a corner of the stage where the hand is not. It shows the picture without its filter, where edges are seen best. */
function Lens({ picture, turn, tilt, corners, at, width, height }: { picture: Drawable; turn: number; tilt: Tilt; corners: Corners; at: Point; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const pen = canvas.current!.getContext("2d")!;
    const sharp = canvas.current!.width / LENS;
    const [wide, tall] = [width * LARGER, height * LARGER];
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.current!.width, canvas.current!.height);
    pen.setTransform(sharp, 0, 0, sharp, sharp * (LENS / 2 - at.x * wide), sharp * (LENS / 2 - at.y * tall));
    pen.save();
    if (!isLevel(tilt)) {
      // So close by, a tilted picture is hardly different from one that is only slanted.
      const { to, from } = tilting(tilt, wide, tall);
      const here = from(at);
      const [right, below] = [to({ x: here.x + 0.001, y: here.y }), to({ x: here.x, y: here.y + 0.001 })];
      const slant = [((right.x - at.x) * wide) / (0.001 * wide), ((right.y - at.y) * tall) / (0.001 * wide), ((below.x - at.x) * wide) / (0.001 * tall), ((below.y - at.y) * tall) / (0.001 * tall)];
      pen.transform(slant[0], slant[1], slant[2], slant[3], at.x * wide - slant[0] * here.x * wide - slant[2] * here.y * tall, at.y * tall - slant[1] * here.x * wide - slant[3] * here.y * tall);
    }
    pen.translate(wide / 2, tall / 2);
    pen.rotate((turn * Math.PI) / 180);
    const [across, down] = turn % 180 ? [tall, wide] : [wide, tall];
    pen.drawImage(picture, -across / 2, -down / 2, across, down);
    pen.restore();
    pen.beginPath();
    corners.forEach(({ x, y }) => pen.lineTo(x * wide, y * tall));
    pen.closePath();
    pen.lineWidth = 2;
    pen.strokeStyle = "#f3b04a";
    pen.stroke();
  }, [picture, turn, tilt, corners, at.x, at.y, width, height]);
  const sharp = Math.min(3, window.devicePixelRatio || 1);
  return (
    <div className={`crop-lens${at.x < 0.5 && at.y < 0.5 ? " is-right" : ""}`} aria-hidden="true">
      <canvas ref={canvas} width={LENS * sharp} height={LENS * sharp} />
    </div>
  );
}
