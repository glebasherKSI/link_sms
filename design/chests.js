// Chest artwork for the single-lootbox prototype. Own SVG, coloured by the --c CSS variable of a parent.
// Every chest has: .lid (flies off on open), .beam (light from inside, shown on open), .spark (twinkles).
'use strict';

const mix = (p, w) => `color-mix(in srgb,var(--c) ${p}%,${w})`;
const stop = (o, color, op = 1) => `<stop offset="${o}" style="stop-color:${color};stop-opacity:${op}"/>`;
const GOLD_STOPS = `${stop(0, '#fff4b8')}${stop(0.45, '#ffc928')}${stop(1, '#b97a00')}`;
const star = (x, y, r) => `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z"/>`;
const sparks = `<g class="spark" fill="#fff">${star(18, 40, 6)}${star(146, 30, 5)}${star(150, 96, 4)}${star(10, 104, 3.5)}</g>`;
const beam = (id, x1, x2) => `<path class="beam" d="M${x1} 76L${x1 - 34} -40H${x2 + 34}L${x2} 76Z" fill="url(#bm${id})"/>`;
const beamGrad = (id) => `<linearGradient id="bm${id}" x1="0" y1="1" x2="0" y2="0">${stop(0, mix(40, '#fff'), 0.95)}${stop(1, 'var(--c)', 0)}</linearGradient>`;
const shadow = '<ellipse cx="80" cy="140" rx="60" ry="7" fill="#000" opacity=".45"/>';

const CHESTS = {
  // wooden treasure chest with gold straps and a gem lock
  treasure: (id) => `<svg viewBox="0 0 160 150" aria-hidden="true"><defs>
    <linearGradient id="b${id}" x1="0" y1="0" x2="0" y2="1">${stop(0, mix(75, '#fff'))}${stop(1, mix(45, '#000'))}</linearGradient>
    <linearGradient id="l${id}" x1="0" y1="0" x2="0" y2="1">${stop(0, mix(55, '#fff'))}${stop(1, mix(70, '#000'))}</linearGradient>
    <linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1">${GOLD_STOPS}</linearGradient>
    <linearGradient id="gm${id}" x1="0" y1="0" x2="1" y2="1">${stop(0, '#fff')}${stop(0.35, mix(60, '#fff'))}${stop(1, mix(60, '#000'))}</linearGradient>
    ${beamGrad(id)}
    <clipPath id="lc${id}"><path d="M18 72V54C18 28 142 28 142 54V72Z"/></clipPath></defs>
    ${shadow}${beam(id, 26, 134)}
    <rect x="20" y="74" width="120" height="58" rx="6" fill="url(#b${id})"/>
    <path d="M20 93H140M20 112H140" stroke="#00000055" stroke-width="1.5"/>
    <rect x="30" y="74" width="12" height="58" fill="url(#g${id})"/><rect x="118" y="74" width="12" height="58" fill="url(#g${id})"/>
    <g fill="#7a4a00"><circle cx="36" cy="84" r="1.8"/><circle cx="36" cy="122" r="1.8"/><circle cx="124" cy="84" r="1.8"/><circle cx="124" cy="122" r="1.8"/></g>
    <rect x="15" y="127" width="130" height="9" rx="3" fill="url(#g${id})" stroke="#8a5a00"/>
    <rect x="20" y="71.5" width="120" height="3.5" rx="1.75" fill="#fff" style="filter:drop-shadow(0 0 6px var(--c)) drop-shadow(0 0 2px #fff)"/>
    <g class="lid">
      <path d="M18 72V54C18 28 142 28 142 54V72Z" fill="url(#l${id})"/>
      <g clip-path="url(#lc${id})"><rect x="30" y="20" width="12" height="60" fill="url(#g${id})"/><rect x="118" y="20" width="12" height="60" fill="url(#g${id})"/></g>
      <path d="M44 41C62 35 98 35 116 41" stroke="#ffffff66" stroke-width="3" stroke-linecap="round" fill="none"/>
      <rect x="15" y="63" width="130" height="9" rx="3" fill="url(#g${id})" stroke="#8a5a00"/>
      <path d="M64 60H96V84Q96 97 80 104Q64 97 64 84Z" fill="url(#g${id})" stroke="#8a5a00" stroke-width="1.2"/>
      <path d="M80 66L90 76L80 88L70 76Z" fill="url(#gm${id})" stroke="#ffffffaa"/>
      <path d="M80 66L84 76L80 88" fill="#ffffff2e"/>
      <circle cx="80" cy="94" r="2.6" fill="#5a3600"/><rect x="79" y="94" width="2" height="5" fill="#5a3600"/>
    </g>${sparks}</svg>`,

  // dark hard case with neon edges and a glowing core
  neon: (id) => `<svg viewBox="0 0 160 150" aria-hidden="true"><defs>
    <radialGradient id="cr${id}">${stop(0, '#fff')}${stop(0.35, mix(70, '#fff'))}${stop(1, 'var(--c)', 0)}</radialGradient>
    <linearGradient id="bd${id}" x1="0" y1="0" x2="0" y2="1">${stop(0, mix(30, '#1a1533'))}${stop(1, '#0c0a18')}</linearGradient>
    ${beamGrad(id)}</defs>
    ${shadow}${beam(id, 28, 132)}
    <path d="M24 76H136L131 128Q130 134 124 134H36Q30 134 29 128Z" fill="url(#bd${id})" style="stroke:${mix(70, '#fff')};filter:drop-shadow(0 0 4px var(--c))" stroke-width="2"/>
    <path d="M38 88H60M100 88H122M42 124H118" style="stroke:${mix(60, 'transparent')}" stroke-width="2" stroke-linecap="round"/>
    <circle cx="80" cy="106" r="20" fill="url(#cr${id})"/>
    <circle cx="80" cy="106" r="13" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="5 3"/>
    <path d="M82 96L74 108H80L78 117L86 104H80Z" fill="#fff"/>
    <rect x="22" y="73" width="116" height="3.5" rx="1.75" fill="#fff" style="filter:drop-shadow(0 0 6px var(--c)) drop-shadow(0 0 2px #fff)"/>
    <g class="lid">
      <path d="M20 74L31 48Q33 44 37 44H123Q127 44 129 48L140 74Z" fill="url(#bd${id})" style="stroke:${mix(70, '#fff')};filter:drop-shadow(0 0 4px var(--c))" stroke-width="2"/>
      <path d="M62 44V36Q62 33 65 33H95Q98 33 98 36V44" fill="none" style="stroke:${mix(70, '#fff')}" stroke-width="4"/>
      <path d="M42 56H118" stroke="#fff" stroke-width="3" stroke-linecap="round" style="filter:drop-shadow(0 0 4px var(--c)) drop-shadow(0 0 8px var(--c))"/>
      <path d="M50 66L58 60L66 66M94 66L102 60L110 66" fill="none" style="stroke:${mix(55, 'transparent')}" stroke-width="2"/>
      <rect x="26" y="68" width="10" height="12" rx="2" style="fill:var(--c)"/><rect x="124" y="68" width="10" height="12" rx="2" style="fill:var(--c)"/>
    </g>${sparks}</svg>`,

  // gift box with a gold satin bow
  gift: (id) => `<svg viewBox="0 0 160 150" aria-hidden="true"><defs>
    <linearGradient id="b${id}" x1="0" y1="0" x2="1" y2="1">${stop(0, mix(80, '#fff'))}${stop(1, mix(50, '#000'))}</linearGradient>
    <linearGradient id="l${id}" x1="0" y1="0" x2="0" y2="1">${stop(0, mix(55, '#fff'))}${stop(1, mix(80, '#000'))}</linearGradient>
    <linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="0">${stop(0, '#b97a00')}${stop(0.5, '#fff0a0')}${stop(1, '#b97a00')}</linearGradient>
    <linearGradient id="gv${id}" x1="0" y1="0" x2="0" y2="1">${GOLD_STOPS}</linearGradient>
    <pattern id="dt${id}" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="2" fill="#ffffff26"/><circle cx="11" cy="11" r="2" fill="#ffffff26"/></pattern>
    ${beamGrad(id)}</defs>
    ${shadow}${beam(id, 30, 130)}
    <rect x="26" y="76" width="108" height="58" rx="6" fill="url(#b${id})"/>
    <rect x="26" y="76" width="108" height="58" rx="6" fill="url(#dt${id})"/>
    <rect x="72" y="76" width="16" height="58" fill="url(#g${id})"/>
    <rect x="24" y="73" width="112" height="3.5" rx="1.75" fill="#fff" style="filter:drop-shadow(0 0 6px var(--c)) drop-shadow(0 0 2px #fff)"/>
    <g class="lid">
      <rect x="20" y="56" width="120" height="20" rx="5" fill="url(#l${id})"/>
      <rect x="24" y="58" width="112" height="4" rx="2" fill="#ffffff40"/>
      <rect x="71" y="56" width="18" height="20" fill="url(#g${id})"/>
      <path d="M80 55C66 26 38 28 44 46C48 56 66 57 80 55Z" fill="url(#gv${id})" stroke="#8a5a00"/>
      <path d="M80 55C94 26 122 28 116 46C112 56 94 57 80 55Z" fill="url(#gv${id})" stroke="#8a5a00"/>
      <path d="M77 54C66 40 52 38 50 44M83 54C94 40 108 38 110 44" fill="none" stroke="#8a5a0088" stroke-width="2"/>
      <ellipse cx="80" cy="55" rx="9" ry="7" fill="url(#gv${id})" stroke="#8a5a00"/>
    </g>${sparks}</svg>`,
};
