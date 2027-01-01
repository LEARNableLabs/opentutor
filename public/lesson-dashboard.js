// #699: Interactive multi-node system dashboard renderer.
// Uses pure DOM / SVG creation (zero innerHTML) so model-authored labels,
// summaries, and metrics are always rendered as safe plain text.

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 640;
const VIEW_H = 340;
const NODE_W = 122;
const NODE_H = 54;
const WALKTHROUGH_MS = 2800;

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function truncate(text, max) {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function toCanvas(xPct, yPct) {
  const padX = NODE_W / 2 + 12;
  const padY = NODE_H / 2 + 16;
  const cx = padX + ((xPct - 5) / 90) * (VIEW_W - padX * 2);
  const cy = padY + ((yPct - 10) / 80) * (VIEW_H - padY * 2);
  return [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10];
}

function edgeEndpoints(a, b, hasReverse) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  // Offset start/end to node border ellipse approximation so arrows meet the node cleanly.
  const rx = NODE_W / 2 + 4;
  const ry = NODE_H / 2 + 4;
  const offset = (vx, vy) => 1 / Math.hypot(vx / rx, vy / ry);
  const dStart = offset(ux, uy);
  const dEnd = offset(-ux, -uy) + 5;
  const sx = a[0] + ux * dStart;
  const sy = a[1] + uy * dStart;
  const ex = b[0] - ux * dEnd;
  const ey = b[1] - uy * dEnd;
  const mx = (sx + ex) / 2;
  const my = (sy + ey) / 2;
  // Slight perpendicular curve so bidirectional or dense links stay legible.
  const bend = hasReverse ? 24 : Math.min(14, dist * 0.06);
  const cx = mx - uy * bend;
  const cy = my + ux * bend;
  const lx = 0.25 * sx + 0.5 * cx + 0.25 * ex;
  const ly = 0.25 * sy + 0.5 * cy + 0.25 * ey;
  // Tangent near end for arrowhead orientation.
  const tx = ex - cx;
  const ty = ey - cy;
  const tLen = Math.hypot(tx, ty) || 1;
  return {
    path: `M${sx.toFixed(1)},${sy.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`,
    ex, ey, tux: tx / tLen, tuy: ty / tLen, lx, ly,
  };
}

function arrowHead(ex, ey, ux, uy) {
  const size = 8;
  const x1 = ex - ux * size + uy * (size * 0.5);
  const y1 = ey - uy * size - ux * (size * 0.5);
  const x2 = ex - ux * size - uy * (size * 0.5);
  const y2 = ey - uy * size + ux * (size * 0.5);
  return `M${x1.toFixed(1)},${y1.toFixed(1)} L${ex.toFixed(1)},${ey.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)}`;
}

export function createLessonDashboard(dashboard) {
  const card = document.createElement('section');
  card.className = 'lesson-dashboard';
  card.setAttribute('aria-label', dashboard.title || 'Interactive system dashboard');

  const views = Array.isArray(dashboard.views) && dashboard.views.length ? dashboard.views : [];
  let viewIndex = 0;
  let selectedNodeId = views[0]?.activeNodes?.[0] || dashboard.nodes[0]?.id || null;
  let playTimer = null;

  const nodeById = new Map(dashboard.nodes.map((node) => [node.id, node]));
  const coords = new Map(dashboard.nodes.map((node) => [node.id, toCanvas(node.x, node.y)]));
  const edgeSet = new Set(dashboard.edges.map((e) => `${e.from}->${e.to}`));

  // ── Header ───────────────────────────────────────────────
  const header = document.createElement('div');
  header.className = 'dashboard-head';
  const titleWrap = document.createElement('div');
  const eyebrow = document.createElement('span');
  eyebrow.className = 'lesson-card-eyebrow';
  eyebrow.textContent = 'Interactive dashboard';
  const titleEl = document.createElement('h3');
  titleEl.className = 'dashboard-title';
  titleEl.textContent = dashboard.title;
  titleWrap.append(eyebrow, titleEl);
  if (dashboard.subtitle) {
    const subEl = document.createElement('p');
    subEl.className = 'dashboard-subtitle';
    subEl.textContent = dashboard.subtitle;
    titleWrap.append(subEl);
  }
  header.append(titleWrap);
  card.append(header);

  // ── View / Scenario Switcher + Walkthrough Play ──────────
  let viewButtons = [];
  let playBtn = null;
  let viewCaption = null;
  const kpiRow = document.createElement('div');
  kpiRow.className = 'dashboard-kpis hidden';

  if (views.length) {
    const bar = document.createElement('div');
    bar.className = 'dashboard-toolbar';
    const tabs = document.createElement('div');
    tabs.className = 'dashboard-views';
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'System states');
    viewButtons = views.map((view, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dashboard-view-btn';
      btn.dataset.viewId = view.id;
      btn.textContent = view.label;
      btn.addEventListener('click', () => {
        stopWalkthrough();
        viewIndex = idx;
        if (view.activeNodes?.length && (!selectedNodeId || !view.activeNodes.includes(selectedNodeId))) {
          selectedNodeId = view.activeNodes[0];
        }
        render();
      });
      tabs.append(btn);
      return btn;
    });
    bar.append(tabs);

    if (views.length > 1) {
      playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'dashboard-play-btn';
      playBtn.textContent = 'Play';
      playBtn.setAttribute('aria-label', 'Play system walkthrough');
      playBtn.addEventListener('click', () => {
        if (playTimer) stopWalkthrough();
        else startWalkthrough();
      });
      bar.append(playBtn);
    }

    card.append(bar);
    viewCaption = document.createElement('p');
    viewCaption.className = 'dashboard-caption';
    viewCaption.setAttribute('aria-live', 'polite');
    card.append(viewCaption);
  }

  card.append(kpiRow);

  // ── SVG Network Graph ────────────────────────────────────
  const stage = document.createElement('div');
  stage.className = 'dashboard-stage';
  const svg = svgEl('svg', {
    viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
    class: 'dashboard-svg',
    role: 'group',
    'aria-label': `${dashboard.title} node network`,
  });
  const edgeLayer = svgEl('g', { class: 'dashboard-edges' });
  const nodeLayer = svgEl('g', { class: 'dashboard-nodes' });
  svg.append(edgeLayer, nodeLayer);
  stage.append(svg);
  card.append(stage);

  // ── Node Inspector Panel ─────────────────────────────────
  const inspector = document.createElement('div');
  inspector.className = 'dashboard-inspector';
  inspector.setAttribute('aria-live', 'polite');
  card.append(inspector);

  function stopWalkthrough() {
    if (playTimer) clearInterval(playTimer);
    playTimer = null;
    if (playBtn) playBtn.textContent = 'Play';
  }

  function startWalkthrough() {
    stopWalkthrough();
    if (views.length <= 1) return;
    if (playBtn) playBtn.textContent = 'Pause';
    playTimer = setInterval(() => {
      if (!card.isConnected) return stopWalkthrough();
      viewIndex = (viewIndex + 1) % views.length;
      const nextView = views[viewIndex];
      if (nextView?.activeNodes?.length) selectedNodeId = nextView.activeNodes[0];
      render();
    }, WALKTHROUGH_MS);
  }

  // Mount interactive node elements once so keyboard focus stays intact across renders.
  const nodeViews = new Map();
  for (const node of dashboard.nodes) {
    const [cx, cy] = coords.get(node.id);
    const g = svgEl('g', {
      class: `dashboard-node dashboard-node-${node.role}`,
      role: 'button',
      tabindex: '0',
      'aria-label': node.label,
      'aria-pressed': 'false',
      'data-node-id': node.id,
    });
    g.append(svgEl('rect', {
      x: (cx - NODE_W / 2).toFixed(1),
      y: (cy - NODE_H / 2).toFixed(1),
      width: NODE_W,
      height: NODE_H,
      rx: 12,
      class: 'dashboard-node-box',
    }));
    const labelEl = svgEl('text', {
      x: cx.toFixed(1),
      y: (cy + 4).toFixed(1),
      class: 'dashboard-node-label',
      'text-anchor': 'middle',
    });
    labelEl.textContent = truncate(node.label, 18);
    const metricEl = svgEl('text', {
      x: cx.toFixed(1),
      y: (cy + 14).toFixed(1),
      class: 'dashboard-node-metric',
      'text-anchor': 'middle',
    });
    g.append(labelEl, metricEl);

    const select = () => {
      selectedNodeId = node.id;
      render();
    };
    g.addEventListener('click', select);
    g.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        select();
      }
    });
    nodeLayer.append(g);
    nodeViews.set(node.id, { g, labelEl, metricEl, cy });
  }

  function renderInspector(currentView) {
    const hadInspectorFocus = typeof document !== 'undefined'
      && typeof inspector.contains === 'function'
      && inspector.contains(document.activeElement);
    const node = nodeById.get(selectedNodeId) || dashboard.nodes[0];
    if (!node) {
      inspector.replaceChildren();
      return;
    }
    const metric = currentView?.metrics?.[node.id] ?? node.metric;
    const head = document.createElement('div');
    head.className = 'dashboard-inspector-head';
    const title = document.createElement('strong');
    title.className = 'dashboard-inspector-name';
    title.textContent = node.label;
    const roleBadge = document.createElement('span');
    roleBadge.className = `dashboard-role-badge dashboard-role-${node.role}`;
    roleBadge.textContent = node.role;
    head.append(title, roleBadge);
    if (metric) {
      const metricEl = document.createElement('span');
      metricEl.className = 'dashboard-inspector-metric';
      metricEl.textContent = metric;
      head.append(metricEl);
    }

    const summary = document.createElement('p');
    summary.className = 'dashboard-inspector-summary';
    summary.textContent = node.summary;

    const incoming = dashboard.edges.filter((e) => e.to === node.id);
    const outgoing = dashboard.edges.filter((e) => e.from === node.id);
    const linksWrap = document.createElement('div');
    linksWrap.className = 'dashboard-inspector-links';

    const makeChip = (prefix, targetId, edgeLabel) => {
      const target = nodeById.get(targetId);
      if (!target) return null;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'dashboard-link-chip';
      chip.textContent = edgeLabel ? `${prefix} ${target.label} (${edgeLabel})` : `${prefix} ${target.label}`;
      chip.addEventListener('click', () => {
        selectedNodeId = target.id;
        render();
        nodeViews.get(target.id)?.g.focus?.();
      });
      return chip;
    };

    for (const e of incoming) {
      const chip = makeChip('←', e.from, e.label);
      if (chip) linksWrap.append(chip);
    }
    for (const e of outgoing) {
      const chip = makeChip('→', e.to, e.label);
      if (chip) linksWrap.append(chip);
    }

    if (linksWrap.children.length) inspector.replaceChildren(head, summary, linksWrap);
    else inspector.replaceChildren(head, summary);
    if (hadInspectorFocus) nodeViews.get(node.id)?.g.focus?.();
  }

  function render() {
    const currentView = views[viewIndex] || null;
    const activeNodeSet = new Set(currentView?.activeNodes || []);
    const activeEdgeSet = new Set(currentView?.activeEdges || []);
    const hasViewFocus = activeNodeSet.size > 0 || activeEdgeSet.size > 0;

    viewButtons.forEach((btn, idx) => {
      btn.setAttribute('aria-pressed', idx === viewIndex ? 'true' : 'false');
    });
    if (viewCaption && currentView) {
      viewCaption.textContent = currentView.caption;
    }

    const kpis = currentView?.kpis || [];
    if (kpis.length) {
      kpiRow.className = 'dashboard-kpis';
      kpiRow.replaceChildren(...kpis.map(({ label, value }) => {
        const tile = document.createElement('div');
        tile.className = 'dashboard-kpi';
        const l = document.createElement('span');
        l.className = 'dashboard-kpi-label';
        l.textContent = label;
        const v = document.createElement('strong');
        v.className = 'dashboard-kpi-value';
        v.textContent = value;
        tile.append(l, v);
        return tile;
      }));
    } else {
      kpiRow.className = 'dashboard-kpis hidden';
      kpiRow.replaceChildren();
    }

    // Draw edges
    const edgeNodes = [];
    for (const edge of dashboard.edges) {
      const fromPt = coords.get(edge.from);
      const toPt = coords.get(edge.to);
      if (!fromPt || !toPt) continue;
      const key = `${edge.from}->${edge.to}`;
      const hasReverse = edgeSet.has(`${edge.to}->${edge.from}`);
      const geom = edgeEndpoints(fromPt, toPt, hasReverse);
      const connectedToSelected = selectedNodeId && (edge.from === selectedNodeId || edge.to === selectedNodeId);
      const isActive = activeEdgeSet.has(key) || connectedToSelected;
      const isDimmed = hasViewFocus && !isActive;

      const g = svgEl('g', {
        class: `dashboard-edge dashboard-edge-${edge.polarity}${isActive ? ' is-active' : ''}${isDimmed ? ' is-dimmed' : ''}`,
      });
      g.append(svgEl('path', { d: geom.path, class: 'dashboard-edge-path' }));
      if (isActive) {
        g.append(svgEl('path', { d: geom.path, class: 'dashboard-edge-flow' }));
      }
      g.append(svgEl('path', { d: arrowHead(geom.ex, geom.ey, geom.tux, geom.tuy), class: 'dashboard-edge-arrow' }));
      if (edge.label) {
        const textEl = svgEl('text', {
          x: geom.lx.toFixed(1),
          y: (geom.ly - 6).toFixed(1),
          class: 'dashboard-edge-label',
          'text-anchor': 'middle',
        });
        textEl.textContent = truncate(edge.label, 22);
        g.append(textEl);
      }
      edgeNodes.push(g);
    }
    edgeLayer.replaceChildren(...edgeNodes);

    // Update mounted nodes in place so keyboard focus is preserved.
    for (const node of dashboard.nodes) {
      const view = nodeViews.get(node.id);
      if (!view) continue;
      const metric = currentView?.metrics?.[node.id] ?? node.metric;
      const isSelected = node.id === selectedNodeId;
      const isActive = activeNodeSet.has(node.id);
      const isDimmed = hasViewFocus && !isActive && !isSelected;

      view.g.setAttribute(
        'class',
        `dashboard-node dashboard-node-${node.role}${isSelected ? ' is-selected' : ''}${isActive ? ' is-active' : ''}${isDimmed ? ' is-dimmed' : ''}`,
      );
      view.g.setAttribute('aria-label', metric ? `${node.label}, ${metric}` : node.label);
      view.g.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      view.labelEl.setAttribute('y', (metric ? view.cy - 5 : view.cy + 4).toFixed(1));
      view.metricEl.textContent = metric ? truncate(metric, 16) : '';
    }
    renderInspector(currentView);
  }

  render();
  return card;
}
