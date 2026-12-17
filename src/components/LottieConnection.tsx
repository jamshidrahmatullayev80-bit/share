import { useEffect, useRef } from 'react';
import lottie, { type AnimationItem } from 'lottie-web';

// Minimal vector Lottie JSON animation representing synchronized bidirectional data rings
const CONNECTION_LOTTIE_DATA = {
  v: '5.7.4',
  fr: 30,
  ip: 0,
  op: 60,
  w: 120,
  h: 120,
  nm: 'LinkPhoneSync',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'OuterRing',
      sr: 1,
      ks: {
        o: { a: 1, k: [{ t: 0, s: [80] }, { t: 30, s: [20] }, { t: 60, s: [80] }] },
        r: { a: 1, k: [{ t: 0, s: [0] }, { t: 60, s: [360] }] },
        p: { a: 0, k: [60, 60, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 1, k: [{ t: 0, s: [85, 85, 100] }, { t: 30, s: [108, 108, 100] }, { t: 60, s: [85, 85, 100] }] },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [84, 84] }, nm: 'Ellipse' },
            {
              ty: 'st',
              c: { a: 0, k: [0.231, 0.51, 0.965, 1] },
              o: { a: 0, k: 100 },
              w: { a: 0, k: 2.5 },
              lc: 2,
              lj: 2,
              d: [{ n: 'd', nm: 'dash', v: { a: 0, k: 18 } }, { n: 'g', nm: 'gap', v: { a: 0, k: 12 } }],
            },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'RingGroup',
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
    {
      ddd: 0,
      ind: 2,
      ty: 4,
      nm: 'InnerRing',
      sr: 1,
      ks: {
        o: { a: 0, k: 90 },
        r: { a: 1, k: [{ t: 0, s: [360] }, { t: 60, s: [0] }] },
        p: { a: 0, k: [60, 60, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [52, 52] }, nm: 'InnerEllipse' },
            {
              ty: 'st',
              c: { a: 0, k: [0.388, 0.4, 0.945, 1] },
              o: { a: 0, k: 100 },
              w: { a: 0, k: 3 },
              lc: 2,
              lj: 2,
              d: [{ n: 'd', nm: 'dash', v: { a: 0, k: 26 } }, { n: 'g', nm: 'gap', v: { a: 0, k: 14 } }],
            },
            { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 } },
          ],
          nm: 'InnerGroup',
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
    },
  ],
};

interface LottieConnectionProps {
  size?: number;
  active?: boolean;
}

export function LottieConnection({ size = 64, active = true }: LottieConnectionProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const anim: AnimationItem = lottie.loadAnimation({
      container: el,
      renderer: 'svg',
      loop: active && !reduced,
      autoplay: active && !reduced,
      animationData: CONNECTION_LOTTIE_DATA,
    });
    return () => {
      anim.destroy();
    };
  }, [active]);

  return (
    <div
      ref={containerRef}
      style={{ width: size, height: size }}
      aria-hidden="true"
      className="shrink-0"
    />
  );
}
