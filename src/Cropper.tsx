import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { draw, WHOLE, type Cut, type Drawable, type PictureEdit } from "./pictures";

/** The smallest part that can be kept. */
const LEAST = 0.03;
const HANDLES: { name: string; x: "left" | "right" | null; y: "top" | "bottom" | null }[] = [
  { name: "top left corner", x: "left", y: "top" },
  { name: "top edge", x: null, y: "top" },
  { name: "top right corner", x: "right", y: "top" },
  { name: "right edge", x: "right", y: null },
  { name: "bottom right corner", x: "right", y: "bottom" },
  { name: "bottom edge", x: null, y: "bottom" },
  { name: "bottom left corner", x: "left", y: "bottom" },
  { name: "left edge", x: "left", y: null },
];

type Handle = (typeof HANDLES)[number];
const between = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Moves one handle, or the whole box when there is none. */
function pulled(cut: Cut, handle: Handle | null, dx: number, dy: number): Cut {
  if (!handle) {
    const x = between(dx, -cut.left, 1 - cut.right);
    const y = between(dy, -cut.top, 1 - cut.bottom);
    return { left: cut.left + x, top: cut.top + y, right: cut.right + x, bottom: cut.bottom + y };
  }
  const next = { ...cut };
  if (handle.x === "left") next.left = between(cut.left + dx, 0, cut.right - LEAST);
  if (handle.x === "right") next.right = between(cut.right + dx, cut.left + LEAST, 1);
  if (handle.y === "top") next.top = between(cut.top + dy, 0, cut.bottom - LEAST);
  if (handle.y === "bottom") next.bottom = between(cut.bottom + dy, cut.top + LEAST, 1);
  return next;
}

/** Shows a picture with a box around the part that is kept. */
export function Cropper({ picture, edit, onChange }: { picture: Drawable; edit: PictureEdit; onChange: (cut: Cut) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const watch = new ResizeObserver(([{ contentRect }]) => setRoom({ width: contentRect.width, height: contentRect.height }));
    watch.observe(stage.current!);
    return () => watch.disconnect();
  }, []);

  const lying = edit.turn % 180 !== 0;
  const [wide, tall] = lying ? [picture.height, picture.width] : [picture.width, picture.height];
  const scale = Math.min(room.width / wide, room.height / tall, 2);
  const [width, height] = [Math.floor(wide * scale), Math.floor(tall * scale)];
  useEffect(() => {
    const canvas = draw(picture, { turn: edit.turn, cut: WHOLE }, 1600);
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "The picture");
    place.current!.replaceChildren(canvas);
  }, [picture, edit.turn]);

  const pull = (event: PointerEvent<HTMLElement>, handle: Handle | null) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const target = event.currentTarget;
    const from = { x: event.clientX, y: event.clientY, cut: edit.cut };
    target.setPointerCapture(event.pointerId);
    const move = (next: globalThis.PointerEvent) => onChange(pulled(from.cut, handle, (next.clientX - from.x) / width, (next.clientY - from.y) / height));
    const end = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("lostpointercapture", end);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("lostpointercapture", end);
  };
  const onKey = (event: KeyboardEvent, handle: Handle) => {
    const by = event.shiftKey ? 0.05 : 0.005;
    const step = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    onChange(pulled(edit.cut, handle, step[0], step[1]));
  };

  const { left, top, right, bottom } = edit.cut;
  const share = (value: number) => `${value * 100}%`;
  const box = { left: share(left), top: share(top), width: share(right - left), height: share(bottom - top) };
  return (
    <div className="crop-stage">
      <div ref={stage} className="crop-room">
        <div className="crop-picture" style={{ width, height }}>
          <div ref={place} />
          <div className="crop-shade"><div style={box} /></div>
          <div className="crop-box" style={box} onPointerDown={(event) => pull(event, null)}>
            {HANDLES.map((handle) => (
              <button
                key={handle.name}
                type="button"
                className={`crop-handle is-x-${handle.x} is-y-${handle.y}`}
                aria-label={`Move the ${handle.name}`}
                onPointerDown={(event) => pull(event, handle)}
                onKeyDown={(event) => onKey(event, handle)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
