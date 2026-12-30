import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, Pencil, X } from 'lucide-react';
import { useVoidCatStore } from '../store/useVoidCatStore';
import { translate } from '../locales';
import { VoidCatAvatar } from './VoidCatAvatar';
import { useModalLayer } from '../hooks/useModalLayer';
import {
  computeSkyScrollMapping,
  findVisibleSkyNodeRange,
  layoutScrollableSkyStars,
  type SkyStarLayoutNode,
} from '../core/logic';

interface SurvivalSkyProps {
  mode: 'station' | 'overlay';
}

/**
 * My Sky (آسمان من):
 * - Decoupled fixed DPR canvas + browser-safe virtual scroll container (DOM spacer capped <= 12,000px).
 * - Zero `position: sticky` GPU tiling glitches even with 500–5,000+ stars.
 * - O(log N) binary-search star culling & O(visible) tap hit-testing for 60fps smoothness.
 * - Native momentum touch-scrolling on mobile; smooth mouse click-drag panning on desktop.
 * - Auto-selects and centers on the latest plotted star on open or addition.
 */
export const SurvivalSky: React.FC<SurvivalSkyProps> = ({ mode }) => {
  const settings = useVoidCatStore((s) => s.settings);
  const points = useVoidCatStore((s) => s.constellationPoints);
  const catchUpToFreshBoot = useVoidCatStore((s) => s.catchUpToFreshBoot);
  const enterHibernationFromSky = useVoidCatStore((s) => s.enterHibernationFromSky);
  const wakeUp = useVoidCatStore((s) => s.wakeUp);
  const setSkyOverlayOpen = useVoidCatStore((s) => s.setSkyOverlayOpen);
  const updateConstellationEcho = useVoidCatStore((s) => s.updateConstellationEcho);

  const lang = settings.uiLanguage;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const [viewportSize, setViewportSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1024,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [selectedStarId, setSelectedStarId] = useState<string | null>(null);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [scrolledAwayFromLatest, setScrolledAwayFromLatest] = useState(false);

  const lastAutoSigRef = useRef<string>('');
  const panRef = useRef<{ startY: number; scrollTop: number; moved: boolean } | null>(null);
  const panMovedAtRef = useRef<number>(0);
  const skyRootRef = useRef<HTMLDivElement | null>(null);

  useModalLayer(mode === 'overlay', skyRootRef, () => {
    if (editingNote) setEditingNote(false);
    else setSkyOverlayOpen(false);
  });

  useEffect(() => {
    if (mode === 'overlay') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && editingNote) {
        setEditingNote(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingNote, mode]);

  useEffect(() => {
    const syncSize = () => {
      const scroller = scrollRef.current;
      const w = scroller && scroller.clientWidth > 0 ? scroller.clientWidth : window.innerWidth;
      const h = scroller && scroller.clientHeight > 0 ? scroller.clientHeight : window.innerHeight;
      setViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    syncSize();
    window.addEventListener('resize', syncSize);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && scrollRef.current) {
      ro = new ResizeObserver(syncSize);
      ro.observe(scrollRef.current);
    }
    return () => {
      window.removeEventListener('resize', syncSize);
      ro?.disconnect();
    };
  }, []);

  const { nodes, totalHeight } = useMemo(
    () => layoutScrollableSkyStars(points, viewportSize.w, viewportSize.h),
    [points, viewportSize.w, viewportSize.h]
  );

  const scrollMapping = useMemo(
    () => computeSkyScrollMapping(totalHeight, viewportSize.h, 120_000),
    [totalHeight, viewportSize.h]
  );

  const syncScrolledAway = useCallback(
    (worldScrollTop: number) => {
      const next = nodes.length > 10 && worldScrollTop > viewportSize.h * 0.55;
      setScrolledAwayFromLatest((prev) => (prev === next ? prev : next));
    },
    [nodes.length, viewportSize.h]
  );

  const scrollToWorldY = useCallback(
    (worldY: number, smooth = false) => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      const targetWorldTop = Math.max(0, worldY - viewportSize.h * 0.42);
      const targetDomTop = scrollMapping.toDomScrollTop(targetWorldTop);
      if (smooth && typeof scroller.scrollTo === 'function') {
        scroller.scrollTo({ top: targetDomTop, behavior: 'smooth' });
      } else {
        scroller.scrollTop = targetDomTop;
      }
      syncScrolledAway(targetWorldTop);
    },
    [scrollMapping, viewportSize.h, syncScrolledAway]
  );

  const nodeById = useMemo(() => {
    const map = new Map<string, SkyStarLayoutNode>();
    for (const n of nodes) map.set(n.point.id, n);
    return map;
  }, [nodes]);

  const selectedNode: SkyStarLayoutNode | null = useMemo(() => {
    if (!selectedStarId) return null;
    return nodeById.get(selectedStarId) ?? null;
  }, [nodeById, selectedStarId]);

  // Draw strictly visible world region into decoupled fixed DPR viewport canvas
  const drawVisibleSky = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, viewportSize.w);
    const vh = Math.max(320, viewportSize.h);
    const targetW = Math.floor(w * dpr);
    const targetH = Math.floor(vh * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${vh}px`;
    }

    const domScrollTop = scrollRef.current?.scrollTop ?? 0;
    const worldScrollTop = scrollMapping.toWorldScrollTop(domScrollTop);
    const viewTop = worldScrollTop;
    const viewBottom = worldScrollTop + vh;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Deep warm-obsidian night sky backdrop
    ctx.fillStyle = '#050507';
    ctx.fillRect(0, 0, w, vh);

    ctx.save();
    ctx.translate(0, -worldScrollTop);

    // Subtle matte galaxy nebula dust band winding gently bottom-to-top
    const centerX = w * 0.5;
    const nebulaSpacing = 260;
    const firstNebIdx = Math.max(0, Math.floor((viewTop - 360) / nebulaSpacing));
    const lastNebIdx = Math.min(
      Math.ceil(totalHeight / nebulaSpacing),
      Math.ceil((viewBottom + 360) / nebulaSpacing)
    );
    for (let s = firstNebIdx; s <= lastNebIdx; s++) {
      const ny = s * nebulaSpacing + 130;
      const nx = centerX + Math.sin(s * 0.85) * Math.min(w * 0.16, 120);
      const rad = Math.min(w * 0.48, 320);
      const neb = ctx.createRadialGradient(nx, ny, 0, nx, ny, rad);
      if (s % 2 === 0) {
        neb.addColorStop(0, 'rgba(34, 40, 68, 0.24)');
        neb.addColorStop(0.55, 'rgba(20, 24, 42, 0.09)');
      } else {
        neb.addColorStop(0, 'rgba(84, 54, 22, 0.16)');
        neb.addColorStop(0.55, 'rgba(34, 26, 22, 0.06)');
      }
      neb.addColorStop(1, 'rgba(5, 5, 7, 0)');
      ctx.fillStyle = neb;
      ctx.beginPath();
      ctx.arc(nx, ny, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Deterministic ambient star dust per 400px band intersecting viewport
    const bandSize = 400;
    const firstBand = Math.max(0, Math.floor((viewTop - 80) / bandSize));
    const lastBand = Math.ceil((viewBottom + 80) / bandSize);
    for (let b = firstBand; b <= lastBand; b++) {
      const yBase = b * bandSize;
      for (let k = 0; k < 20; k++) {
        const seed = b * 997 + k * 131 + 17;
        const dx = ((seed * 2654435761) >>> 0) % w;
        const dy = yBase + (((seed * 1597334677) >>> 0) % bandSize);
        if (dy < viewTop - 20 || dy > viewBottom + 20) continue;
        const dr = k % 6 === 0 ? 1.25 : 0.72;
        const alpha = k % 4 === 0 ? 0.3 : 0.14;
        ctx.fillStyle = `rgba(222, 218, 210, ${alpha})`;
        ctx.beginPath();
        ctx.arc(dx, dy, dr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // O(log N) binary-searched visible slice of stars
    const visibleRange = findVisibleSkyNodeRange(nodes, viewTop, viewBottom, 180);

    if (visibleRange && nodes.length > 1) {
      const { startIdx, endIdx } = visibleRange;
      ctx.strokeStyle = 'rgba(154, 146, 136, 0.34)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = startIdx; i <= endIdx; i++) {
        const node = nodes[i];
        if (i === startIdx) ctx.moveTo(node.px, node.py);
        else ctx.lineTo(node.px, node.py);
      }
      ctx.stroke();
    }

    // Pass 1: Draw all visible stars, halos, and selection rings
    if (visibleRange) {
      const { startIdx, endIdx } = visibleRange;
      const activeId = selectedNode?.point.id ?? null;

      for (let idx = startIdx; idx <= endIdx; idx++) {
        const node = nodes[idx];
        const { px, py, point } = node;
        if (py < viewTop - 90 || py > viewBottom + 90) continue;

        const isSelected = activeId === point.id;
        const isLatest = idx === nodes.length - 1;
        const baseRadius = point.intensity === 'deep' ? 5.2 : 3.8;
        const radius = isSelected ? 6.8 : isLatest ? Math.max(baseRadius, 5.2) : baseRadius;

        const grad = ctx.createRadialGradient(px, py, 0, px, py, radius * 4.4);
        grad.addColorStop(
          0,
          isSelected || isLatest
            ? 'rgba(237, 170, 90, 0.72)'
            : point.intensity === 'deep'
            ? 'rgba(229, 154, 70, 0.36)'
            : 'rgba(228, 224, 216, 0.3)'
        );
        grad.addColorStop(
          0.45,
          isSelected || isLatest ? 'rgba(229, 154, 70, 0.2)' : 'rgba(182, 178, 172, 0.08)'
        );
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, radius * 4.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isSelected || isLatest ? '#EDAA5A' : '#EFECE6';
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();

        // Crisp bright core sparkle
        ctx.fillStyle = '#FFFDF7';
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.5, radius * 0.35), 0, Math.PI * 2);
        ctx.fill();

        if (isSelected) {
          ctx.strokeStyle = 'rgba(237, 170, 90, 0.85)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(px, py, radius + 7.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Pass 2 (TOP LAYER): Draw day labels cleanly ABOVE stars so labels NEVER fall under any star or halo
      const showEveryStarLabel = nodes.length <= 20;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.direction =
        typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
      for (let idx = startIdx; idx <= endIdx; idx++) {
        const node = nodes[idx];
        const { px, py, point } = node;
        if (py < viewTop - 60 || py > viewBottom + 60) continue;

        const isSelected = activeId === point.id;
        const isLatest = idx === nodes.length - 1;
        const isMilestone = idx === 0 || (idx + 1) % 10 === 0;
        if (!showEveryStarLabel && !isSelected && !isLatest && !isMilestone) continue;

        const baseRadius = point.intensity === 'deep' ? 5.2 : 3.8;
        const radius = isSelected ? 6.8 : isLatest ? Math.max(baseRadius, 5.2) : baseRadius;
        const labelText =
          isSelected || isLatest || showEveryStarLabel
            ? translate(lang, 'sky.dayLabel', { day: node.dayNumber })
            : `#${node.dayNumber}`;

        ctx.font =
          isSelected || isLatest
            ? "600 11px 'Vazirmatn', system-ui, -apple-system, sans-serif"
            : "500 10px 'Vazirmatn', ui-monospace, SFMono-Regular, Menlo, monospace";
        const measuredW = ctx.measureText(labelText).width;
        const clampedX = Math.max(
          measuredW / 2 + 12,
          Math.min(w - measuredW / 2 - 12, px)
        );
        // Place cleanly above star halo; only flip below if near the top header area
        const placeBelow = py - worldScrollTop < 110;
        const labelY = placeBelow ? py + radius + 16 : py - radius - 14;
        ctx.textBaseline = placeBelow ? 'top' : 'bottom';

        // Crisp dark halo stroke behind text guarantees 100% legibility over lines & star glows
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(5, 5, 7, 0.92)';
        ctx.strokeText(labelText, clampedX, labelY);
        ctx.fillStyle =
          isSelected || isLatest
            ? 'rgba(245, 191, 118, 0.96)'
            : 'rgba(210, 202, 190, 0.78)';
        ctx.fillText(labelText, clampedX, labelY);
      }
    }

    ctx.restore();
  }, [nodes, totalHeight, viewportSize.w, viewportSize.h, scrollMapping, selectedNode, lang]);

  // Auto-select & center on the latest plotted or updated star on open or data change
  useEffect(() => {
    if (nodes.length === 0) {
      lastAutoSigRef.current = '';
      setSelectedStarId(null);
      return;
    }

    const latestNode = nodes[nodes.length - 1];
    const sig = `${nodes.length}:${latestNode.point.id}:${latestNode.point.timestamp}`;
    const invalidSelection =
      selectedStarId !== null && !nodes.some((n) => n.point.id === selectedStarId);
    const shouldAutoSelect = lastAutoSigRef.current !== sig || invalidSelection;

    if (shouldAutoSelect) {
      lastAutoSigRef.current = sig;
      setSelectedStarId(latestNode.point.id);
      setEditingNote(false);
      scrollToWorldY(latestNode.py, false);
    }
  }, [nodes, selectedStarId, scrollToWorldY]);

  useEffect(() => {
    drawVisibleSky();
    const frame = requestAnimationFrame(() => drawVisibleSky());
    return () => cancelAnimationFrame(frame);
  }, [drawVisibleSky]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handleScroll = () => {
    const domTop = scrollRef.current?.scrollTop ?? 0;
    syncScrolledAway(scrollMapping.toWorldScrollTop(domTop));
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      drawVisibleSky();
    });
  };

  // Mouse-only click-and-drag panning (never fights native mobile touch momentum scrolling!)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    panRef.current = {
      startY: e.clientY,
      scrollTop: scroller.scrollTop,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    const scroller = scrollRef.current;
    if (!panRef.current || !scroller) return;
    const dy = e.clientY - panRef.current.startY;
    if (Math.abs(dy) > 6) {
      panRef.current.moved = true;
      scroller.scrollTop = panRef.current.scrollTop - dy;
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    if (panRef.current?.moved) {
      panMovedAtRef.current = Date.now();
    }
    panRef.current = null;
  };

  const handleViewportClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (panRef.current?.moved || Date.now() - panMovedAtRef.current < 100) return;
    const scroller = scrollRef.current;
    if (!scroller || nodes.length === 0) return;

    const rect = scroller.getBoundingClientRect();
    const worldScrollTop = scrollMapping.toWorldScrollTop(scroller.scrollTop);
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top + worldScrollTop;

    // Fast O(visible) hit-test strictly on visible stars near tap
    const range = findVisibleSkyNodeRange(nodes, cy - 60, cy + 60, 40);
    if (!range) return;

    let closest: SkyStarLayoutNode | null = null;
    let minDist = 32;
    for (let i = range.startIdx; i <= range.endIdx; i++) {
      const node = nodes[i];
      const dist = Math.hypot(node.px - cx, node.py - cy);
      if (dist < minDist) {
        minDist = dist;
        closest = node;
      }
    }

    if (closest) {
      setSelectedStarId(closest.point.id);
      setEditingNote(false);
      setNoteDraft(closest.point.echoLine ?? '');
    }
  };

  const handleSaveEcho = async () => {
    if (!selectedNode) return;
    await updateConstellationEcho(selectedNode.point.id, noteDraft);
    setEditingNote(false);
  };

  const handleJumpToLatest = () => {
    if (nodes.length === 0) return;
    const latest = nodes[nodes.length - 1];
    setSelectedStarId(latest.point.id);
    setEditingNote(false);
    scrollToWorldY(latest.py, true);
  };

  return (
    <div
      ref={skyRootRef}
      data-testid="survival-sky-container"
      className="fixed inset-0 z-[45] flex flex-col bg-[#050507] text-[#EFEAE1] vc-backdrop-enter"
    >
      {/* Decoupled fixed viewport canvas (zero sticky layer detachment at any star count) */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 block pointer-events-none"
      />

      {points.length === 0 && (
        <div
          data-testid="sky-empty-state"
          className="fixed inset-0 flex flex-col items-center justify-center px-6 text-center pointer-events-none gap-4"
        >
          <VoidCatAvatar state="stargazer" size={112} className="opacity-90" />
          <p className="max-w-xs text-sm leading-7 text-[#C4BCB0]">
            {translate(lang, 'sky.empty')}
          </p>
        </div>
      )}

      {/* Virtualized scroll layer mapped safely to arbitrarily large star worlds */}
      <div
        ref={scrollRef}
        dir="ltr"
        data-testid="sky-scroll-viewport"
        onScroll={handleScroll}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onClick={handleViewportClick}
        className="absolute inset-0 overflow-y-auto overflow-x-hidden select-none cursor-grab active:cursor-grabbing"
      >
        <div
          data-testid="sky-scroll-spacer"
          style={{ height: `${scrollMapping.domHeight}px`, width: '100%' }}
        />
      </div>

      {/* Top quiet header */}
      <div className="fixed top-0 left-0 right-0 px-5 pb-4 pt-safe flex items-center justify-between gap-3 pointer-events-none bg-gradient-to-b from-[#050507]/90 via-[#050507]/50 to-transparent">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 data-testid="sky-title" className="text-base font-medium text-[#EFEAE1] truncate">
              {translate(lang, 'sky.title')}
            </h1>
            {points.length > 0 && (
              <span
                data-testid="sky-star-count"
                className="font-timer text-xs text-[#E59A46]/90 shrink-0"
              >
                {points.length}
              </span>
            )}
          </div>
          {points.length > 0 && (
            <p className="text-xs text-[#A69D90] mt-1">
              {totalHeight > viewportSize.h + 40
                ? translate(lang, 'sky.panHint')
                : translate(lang, 'sky.tapHint')}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 pointer-events-auto">
          {scrolledAwayFromLatest && (
            <button
              type="button"
              data-testid="sky-jump-latest-btn"
              onClick={handleJumpToLatest}
              aria-label={translate(lang, 'sky.dayLabel', {
                day: nodes[nodes.length - 1]?.dayNumber ?? points.length,
              })}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#2B2722] bg-[#161412]/90 text-[#E59A46] hover:border-[#E59A46]/60 transition-colors"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            data-testid="sky-close-btn"
            onClick={() => {
              if (mode === 'station') {
                if (catchUpToFreshBoot) void wakeUp();
                else void enterHibernationFromSky();
              } else {
                setSkyOverlayOpen(false);
              }
            }}
            className="min-h-[44px] px-4 rounded-xl border border-[#2B2722] bg-[#161412]/90 text-xs text-[#EFEAE1] hover:border-[#E59A46]/60 transition-colors whitespace-nowrap"
          >
            {translate(
              lang,
              mode === 'station'
                ? catchUpToFreshBoot
                  ? 'sky.startFreshDay'
                  : 'sky.enterHibernation'
                : 'sky.closeSky'
            )}
          </button>
        </div>
      </div>

      {/* Star detail bar: defaults to latest star on open; explicit Day N + 1-line summary + inline Edit */}
      {selectedNode && (
        <div
          data-testid="sky-echo-bar"
          style={{
            bottom:
              'max(1.5rem, calc(100dvh - var(--vc-vvh, 100dvh) - var(--vc-vvt, 0px) + 1rem))',
          }}
          className="fixed left-1/2 -translate-x-1/2 w-[92%] max-w-lg rounded-2xl border border-[#2B2722] bg-[#141210]/95 backdrop-blur-md px-5 py-4 space-y-2.5 text-[#EFEAE1] shadow-xl"
        >
          <div className="flex items-center justify-between gap-3">
            <span data-testid="sky-day-label" className="text-xs font-timer text-[#E59A46]">
              {translate(lang, 'sky.dayLabel', { day: selectedNode.dayNumber })}
            </span>
            <div className="flex items-center gap-1">
              {!editingNote && (
                <button
                  type="button"
                  data-testid="sky-edit-note-btn"
                  onClick={() => {
                    setNoteDraft(selectedNode.point.echoLine || '');
                    setEditingNote(true);
                  }}
                  aria-label={translate(lang, 'sky.editNote')}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#A69D90] hover:text-[#EFEAE1] transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectedStarId(null);
                  setEditingNote(false);
                }}
                aria-label={translate(lang, 'hud.close')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#A69D90] hover:text-[#EFEAE1] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {editingNote ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                dir="auto"
                data-testid="sky-edit-note-input"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveEcho();
                  }
                }}
                placeholder={translate(lang, 'sky.editPlaceholder')}
                className="flex-1 min-h-[40px] px-3 rounded-xl border border-[#2B2722] bg-[#0B0A09] text-sm text-[#EFEAE1] focus:outline-none focus:border-[#E59A46]"
              />
              <button
                type="button"
                data-testid="sky-save-note-btn"
                onClick={() => void handleSaveEcho()}
                aria-label={translate(lang, 'hud.save')}
                className="min-h-[40px] px-3.5 rounded-xl border border-[#E59A46]/65 bg-[#2B2014] text-xs text-[#F7E5CE] flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{translate(lang, 'hud.save')}</span>
              </button>
            </div>
          ) : (
            <p
              dir="auto"
              data-testid="sky-echo-text"
              className="text-sm leading-7 text-start break-words [overflow-wrap:anywhere] max-h-36 overflow-y-auto"
            >
              {selectedNode.point.echoLine || translate(lang, 'sky.defaultEcho')}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
