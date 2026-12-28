'use client';

import './road-trip-animation.css';

import { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { MotionPathPlugin } from 'gsap/MotionPathPlugin';

// Register plugins & performance optimization
if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger, MotionPathPlugin, useGSAP);
  gsap.ticker.lagSmoothing(0);
}

export default function RoadTripAnimation() {
  const containerRef = useRef<HTMLDivElement>(null);
  const camperRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      // Nur auf Desktop-Viewports (>= 1024 px) und ohne Bewegungsminderung aktivieren:
      // Unterhalb von `lg` ist der Container ohnehin unsichtbar, und GSAP-Timelines mit
      // `scrub` werden von CSS-Media-Queries nicht automatisch abgeschaltet.
      const isDesktop =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(min-width: 1024px)').matches;
      const allowsMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: no-preference)').matches;

      if (!isDesktop || !allowsMotion) {
        if (camperRef.current) {
          camperRef.current.style.opacity = '0';
        }
        return;
      }

      const container = containerRef.current;
      const path = container?.querySelector<SVGPathElement>('#road-path');
      const pageWrapper = document.querySelector('#ausbau-page');

      if (!container || !path || !camperRef.current || !pageWrapper) return;

      // Dynamic will-change for performance (Lighthouse optimization)
      let scrollTimeout: ReturnType<typeof setTimeout> | undefined;
      const handleScroll = () => {
        if (containerRef.current) {
          containerRef.current.style.willChange = 'transform';
          containerRef.current.classList.add('is-scrolling');
        }
        if (camperRef.current) camperRef.current.style.willChange = 'transform';

        clearTimeout(scrollTimeout);
        scrollTimeout = setTimeout(() => {
          if (containerRef.current) {
            containerRef.current.style.willChange = 'auto';
            containerRef.current.classList.remove('is-scrolling');
          }
          if (camperRef.current) camperRef.current.style.willChange = 'auto';
        }, 100);
      };

      window.addEventListener('scroll', handleScroll, { passive: true });

      // SVG Path length for building effect
      const pathLength = path.getTotalLength();
      gsap.set(path, { strokeDasharray: pathLength, strokeDashoffset: pathLength });

      // Chapter headings for passive scale pulse
      const chapters = Array.from(pageWrapper.querySelectorAll('h2, h3'));

      // Cache animated SVG nodes and transition flags outside onUpdate
      const headlights = Array.from(container.querySelectorAll('.camper-headlight'));
      const landmarks = Array.from(container.querySelectorAll('.landmark')).map((element) => ({
        element,
        pos: parseFloat(element.getAttribute('data-pos') ?? '0'),
        visible: false,
      }));
      let headlightsVisible = false;

      // Animate the camper along the SVG path
      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: pageWrapper,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 2,
          onUpdate: (self) => {
            const progress = self.progress;

            // Road building effect
            gsap.set(path, { strokeDashoffset: pathLength * (1 - progress) });

            // Evening Mode (Headlights)
            const nextHeadlightsVisible = progress > 0.7;
            if (nextHeadlightsVisible !== headlightsVisible) {
              headlightsVisible = nextHeadlightsVisible;
              if (headlights.length > 0) {
                gsap.to(headlights, { opacity: nextHeadlightsVisible ? 1 : 0, duration: 0.3, force3D: true });
              }
            }

            // Landmarks fade in
            for (const landmark of landmarks) {
              const nextVisible = progress > landmark.pos;
              if (nextVisible !== landmark.visible) {
                landmark.visible = nextVisible;
                gsap.to(landmark.element, { opacity: nextVisible ? 1 : 0, duration: 0.5, force3D: true });
              }
            }
          },
        },
      });

      // Camper scale animation when passing chapters
      chapters.forEach((chapter) => {
        ScrollTrigger.create({
          trigger: chapter,
          start: 'top center',
          onEnter: () => {
            gsap.to(camperRef.current, { scale: 1.2, duration: 0.2, yoyo: true, repeat: 1, force3D: true });
          },
          onEnterBack: () => {
            gsap.to(camperRef.current, { scale: 1.2, duration: 0.2, yoyo: true, repeat: 1, force3D: true });
          },
        });
      });

      tl.to(
        camperRef.current,
        {
          motionPath: {
            path: path,
            align: path,
            alignOrigin: [0.5, 0.5],
            autoRotate: 90,
          },
          ease: 'none',
          duration: 1,
          force3D: true,
        },
        0
      );

      // Reveal the camper
      if (camperRef.current) {
        gsap.to(camperRef.current, { opacity: 1, duration: 0.5, force3D: true });
      }

      return () => {
        clearTimeout(scrollTimeout);
        window.removeEventListener('scroll', handleScroll);
      };
    },
    { scope: containerRef }
  );

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="road-trip-animation gpu-accelerated pointer-events-none fixed top-0 left-0 z-10 h-screen w-24 opacity-0 md:w-32 lg:w-48 lg:opacity-100"
      style={{ isolation: 'isolate', willChange: 'transform', backfaceVisibility: 'hidden' }} // Layer Isolation + GPU
    >
      <svg
        className="speed-svg h-full w-full"
        viewBox="0 0 200 1000"
        preserveAspectRatio="xMidYMid slice"
        shapeRendering="optimizeSpeed"
      >
        <rect x="0" y="0" width="200" height="1000" fill="transparent" />

        {/* The Road - Base (Subtle background) */}
        <path
          d="M 100 10 C 160 200, 40 350, 100 500 C 160 650, 40 800, 100 950 L 100 1000"
          fill="none"
          stroke="var(--rule-strong)"
          strokeWidth="1"
          opacity="0.1"
          strokeDasharray="4 4"
          className="gpu-accelerated"
          style={{ willChange: 'transform', backfaceVisibility: 'hidden' }}
        />

        {/* The Road - Animated building path */}
        <path
          id="road-path"
          d="M 100 10 C 160 200, 40 350, 100 500 C 160 650, 40 800, 100 950 L 100 1000"
          fill="none"
          stroke="var(--rule-strong)"
          strokeWidth="4"
          strokeDasharray="8 10"
          strokeLinecap="round"
          className="gpu-accelerated"
          style={{ willChange: 'transform', backfaceVisibility: 'hidden' }}
        />

        {/* Landmarks */}
        <g className="landmark" data-pos="0.3" style={{ opacity: 0 }}>
          {/* Fir Tree Symbol */}
          <path d="M 140 300 L 150 280 L 160 300 Z" fill="var(--ok)" />
          <path d="M 142 315 L 150 295 L 158 315 Z" fill="var(--ok)" />
          <rect x="148" y="315" width="4" height="6" fill="var(--oxide)" />
        </g>

        <g className="landmark" data-pos="0.6" style={{ opacity: 0 }}>
          {/* Mountain Symbol */}
          <path d="M 30 600 L 50 560 L 70 600 Z" fill="var(--text-low)" />
          <path d="M 45 570 L 50 560 L 55 570 Z" fill="var(--surface-raised)" />
        </g>

        {/* The Beach Area */}
        <path
          d="M 0 940 Q 100 920 200 950 L 200 1000 L 0 1000 Z"
          fill="color-mix(in srgb, var(--warn) 38%, var(--surface-canvas))"
        />
        <path
          d="M 0 970 Q 100 960 200 980 L 200 1000 L 0 1000 Z"
          fill="color-mix(in srgb, var(--wire-ac) 32%, var(--surface-canvas))"
        />
      </svg>

      {/* The Camper Icon */}
      <div
        ref={camperRef}
        className="road-trip-camper gpu-accelerated absolute flex h-12 w-12 items-center justify-center rounded-xl border-2 border-moss bg-bone text-moss"
        style={{ top: 0, left: 0, opacity: 0, willChange: 'transform', backfaceVisibility: 'hidden' }}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="relative h-8 w-8"
        >
          <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" />
          <circle cx="7" cy="17" r="2.5" fill="var(--text-high)" stroke="none" />
          <path d="M9 17h6" />
          <circle cx="17" cy="17" r="2.5" fill="var(--text-high)" stroke="none" />

          {/* Headlights (Evening Mode) */}
          <circle
            className="camper-headlight"
            cx="21"
            cy="13"
            r="1.5"
            fill="var(--warn)"
            style={{ opacity: 0 }}
          />
          <circle
            className="camper-headlight"
            cx="21"
            cy="15"
            r="1"
            fill="var(--warn)"
            style={{ opacity: 0 }}
          />
        </svg>
      </div>
    </div>
  );
}
