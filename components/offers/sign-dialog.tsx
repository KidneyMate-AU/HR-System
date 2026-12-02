"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const SIGN_CONSENT = "I agree to sign this document electronically. My typed name and drawn signature will be added to the document as my signature.";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The name the employee must type, shown for reference. */
  legalName: string;
  noun: string;
  pending: boolean;
  error: string | null;
  onSign: (typedName: string, signatureDataUrl: string) => void;
};

const W = 640;
const H = 240;

/** "Sign and accept": typed legal name, a canvas to draw on (pointer and touch), consent, then submit. */
export function SignDialog({ open, onOpenChange, legalName, noun, pending, error, onSign }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [name, setName] = useState("");
  const [inked, setInked] = useState(false);
  const [consent, setConsent] = useState(false);

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height };
  }

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const { x, y } = point(e);
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111111";
    ctx.beginPath();
    ctx.moveTo(x, y);
    // A dot for a tap.
    ctx.lineTo(x + 0.01, y + 0.01);
    ctx.stroke();
    setInked(true);
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    const { x, y } = point(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function up() {
    drawing.current = false;
  }

  function clear() {
    canvas.current?.getContext("2d")?.clearRect(0, 0, W, H);
    setInked(false);
  }

  const ready = name.trim().length > 0 && inked && consent && !pending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Sign and accept</DialogTitle>
          <DialogDescription>Sign this {noun} to accept it. This can&apos;t be changed afterwards.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <p className="text-sm">
            Your full legal name: <strong>{legalName}</strong>
          </p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sign-name">Type your full legal name</Label>
            <Input id="sign-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={120} />
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="sign-canvas">Draw your signature</Label>
              <Button type="button" variant="outline" size="sm" onClick={clear} disabled={!inked}>
                Clear
              </Button>
            </div>
            <canvas
              id="sign-canvas"
              ref={canvas}
              width={W}
              height={H}
              aria-label="Signature box"
              data-testid="signature-canvas"
              className="w-full min-w-[320px] cursor-crosshair rounded-lg border bg-white"
              style={{ touchAction: "none", aspectRatio: `${W} / ${H}`, minHeight: 140 }}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
            />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>{SIGN_CONSENT}</span>
          </label>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!ready}
            onClick={() => canvas.current && onSign(name.trim(), canvas.current.toDataURL("image/png"))}
          >
            Sign and accept
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
