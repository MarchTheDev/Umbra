import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { draw, type Drawable, type PictureEdit } from "./pictures";
import { pulled, WHOLE, type Corners, type Point } from "./shape";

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

/** Shows a picture with a frame around the part that is kept. Its corners move freely, so paper that lies askew fits too. */
export function Cropper({ picture, edit, onChange }: { picture: Drawable; edit: PictureEdit; onChange: (corners: Corners) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  /** The handle being moved, shown larger in the lens. */
  const [held, setHeld] = useState<number[] | null>(null);
  useEffect(() => {
    const watch = new ResizeObserver(([{ contentRect }]) => setRoom({ width: contentRect.width, height: contentRect.height }));
    watch.observe(stage.current!);
    return () => watch.disconnect();
  }, []);

  const lying = edit.turn % 180 !== 0;
  const [wide, tall] = lying ? [picture.height, picture.width] : [picture.width, picture.height];
  const scale = Math.min(room.width / wide, room.height / tall, 2);
  const [width, height] = [Math.floor(wide * scale), Math.floor(tall * scale)];
  // A filter takes a moment, and must not hold up its slider.
  const filters = useDeferredValue(edit.filters);
  const canvas = useMemo(() => draw(picture, { turn: edit.turn, corners: WHOLE, filters }, 1600), [picture, edit.turn, filters]);
  useEffect(() => {
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "The picture");
    place.current!.replaceChildren(canvas);
  }, [canvas]);

  const pull = (event: PointerEvent<Element>, moves: number[]) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement;
    const from = { x: event.clientX, y: event.clientY, corners: edit.corners };
    let last = edit.corners;
    target.setPointerCapture(event.pointerId);
    if (moves !== ALL) setHeld(moves);
    const move = (next: globalThis.PointerEvent) => {
      const corners = pulled(from.corners, moves, (next.clientX - from.x) / width, (next.clientY - from.y) / height);
      // Past a limit the frame stays where it last was, rather than jumping back to where it began.
      if (corners !== from.corners) last = corners;
      onChange(last);
    };
    const end = () => {
      setHeld(null);
      target.removeEventListener("pointermove", move);
      target.removeEventListener("lostpointercapture", end);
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
    onChange(pulled(edit.corners, moves, step[0], step[1]));
  };

  const points = edit.corners.map(({ x, y }) => `${x * width},${y * height}`);
  return (
    <div className="crop-stage">
      <div ref={stage} className="crop-room">
        <div className="crop-picture" style={{ width, height }}>
          <div ref={place} />
          <svg className="crop-frame" width={width} height={height}>
            <path className="crop-shade" fillRule="evenodd" d={`M0 0H${width}V${height}H0ZM${points.join("L")}Z`} />
            <polygon points={points.join(" ")} onPointerDown={(event) => pull(event, ALL)} />
          </svg>
          {HANDLES.map(({ name, moves, cursor }) => {
            const { x, y } = centre(edit.corners, moves);
            return (
              <button
                key={name}
                type="button"
                className={`crop-handle${moves.length > 1 ? " is-edge" : ""}`}
                style={{ left: x * width, top: y * height, cursor }}
                aria-label={`Move the ${name}`}
                onPointerDown={(event) => pull(event, moves)}
                onKeyDown={(event) => onKey(event, moves)}
                onBlur={() => setHeld(null)}
              />
            );
          })}
        </div>
      </div>
      {held && <Lens picture={canvas} corners={edit.corners} at={centre(edit.corners, held)} width={width} height={height} />}
    </div>
  );
}

const LENS = 176;
const LARGER = 4;

/** The place under a handle, larger, in a corner of the stage where the hand is not. */
function Lens({ picture, corners, at, width, height }: { picture: HTMLCanvasElement; corners: Corners; at: Point; width: number; height: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const pen = canvas.current!.getContext("2d")!;
    const sharp = canvas.current!.width / LENS;
    const [wide, tall] = [width * LARGER, height * LARGER];
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.current!.width, canvas.current!.height);
    pen.setTransform(sharp, 0, 0, sharp, sharp * (LENS / 2 - at.x * wide), sharp * (LENS / 2 - at.y * tall));
    pen.drawImage(picture, 0, 0, wide, tall);
    pen.beginPath();
    corners.forEach(({ x, y }) => pen.lineTo(x * wide, y * tall));
    pen.closePath();
    pen.lineWidth = 2;
    pen.strokeStyle = "#f3b04a";
    pen.stroke();
  }, [picture, corners, at.x, at.y, width, height]);
  const sharp = Math.min(3, window.devicePixelRatio || 1);
  return (
    <div className={`crop-lens${at.x < 0.5 && at.y < 0.5 ? " is-right" : ""}`} aria-hidden="true">
      <canvas ref={canvas} width={LENS * sharp} height={LENS * sharp} />
    </div>
  );
}
