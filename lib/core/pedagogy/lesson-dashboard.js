// #699: Interactive multi-node system dashboard validator & planner prompt.
// Strictly rebuilds every record from an allowlist so model output can never
// inject executable markup, URLs, or unbounded payloads.

const MIN_NODES = 2;
const MAX_NODES = 10;
const MIN_EDGES = 1;
const MAX_EDGES = 16;
const MAX_VIEWS = 6;
const MAX_KPIS = 4;

const MAX_TITLE = 80;
const MAX_SUBTITLE = 140;
const MAX_NODE_LABEL = 36;
const MAX_NODE_SUMMARY = 220;
const MAX_METRIC = 24;
const MAX_EDGE_LABEL = 36;
const MAX_VIEW_LABEL = 28;
const MAX_CAPTION = 180;
const MAX_KPI_LABEL = 24;

const NODE_ROLES = new Set(['input', 'process', 'decision', 'output', 'hub', 'store']);
const EDGE_POLARITIES = new Set(['neutral', 'positive', 'negative']);
const ID_PATTERN = /^[a-zA-Z][\w-]{0,23}$/u;

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const plain = (value, max) => typeof value === 'string' && value.length <= max
  && !/[\x00-\x1f\x7f\u2028\u2029]/u.test(value) && value.trim();
const percentCoord = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

export const edgeKey = (from, to) => `${from}->${to}`;

export function validateLessonDashboard(input) {
  if (!record(input)) return null;
  const title = plain(input.title, MAX_TITLE);
  if (!title) return null;
  const subtitle = input.subtitle == null ? undefined : plain(input.subtitle, MAX_SUBTITLE);
  if (input.subtitle != null && !subtitle) return null;

  if (!Array.isArray(input.nodes) || input.nodes.length < MIN_NODES || input.nodes.length > MAX_NODES) return null;
  if (!Array.isArray(input.edges) || input.edges.length < MIN_EDGES || input.edges.length > MAX_EDGES) return null;

  const nodeMap = new Map();
  for (const raw of input.nodes) {
    if (!record(raw)) return null;
    const { id, role, x, y } = raw;
    const label = plain(raw.label, MAX_NODE_LABEL);
    const summary = plain(raw.summary, MAX_NODE_SUMMARY);
    const metric = raw.metric == null ? undefined : plain(raw.metric, MAX_METRIC);
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || nodeMap.has(id)) return null;
    if (!label || !summary || !NODE_ROLES.has(role)) return null;
    if (raw.metric != null && !metric) return null;
    if (!percentCoord(x, 5, 95) || !percentCoord(y, 10, 90)) return null;
    nodeMap.set(id, {
      id,
      label,
      role,
      summary,
      ...(metric && { metric }),
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
    });
  }

  const edgeKeys = new Set();
  const edges = [];
  for (const raw of input.edges) {
    if (!record(raw)) return null;
    const { from, to } = raw;
    if (!nodeMap.has(from) || !nodeMap.has(to) || from === to) return null;
    const key = edgeKey(from, to);
    if (edgeKeys.has(key)) return null;
    const polarity = raw.polarity == null ? 'neutral' : raw.polarity;
    if (!EDGE_POLARITIES.has(polarity)) return null;
    const label = raw.label == null ? undefined : plain(raw.label, MAX_EDGE_LABEL);
    if (raw.label != null && !label) return null;
    edgeKeys.add(key);
    edges.push({ from, to, polarity, ...(label && { label }) });
  }

  const views = [];
  if (input.views != null) {
    if (!Array.isArray(input.views) || input.views.length > MAX_VIEWS) return null;
    const seenViews = new Set();
    for (const raw of input.views) {
      if (!record(raw)) return null;
      const { id } = raw;
      const label = plain(raw.label, MAX_VIEW_LABEL);
      const caption = plain(raw.caption, MAX_CAPTION);
      if (typeof id !== 'string' || !ID_PATTERN.test(id) || seenViews.has(id)) return null;
      if (!label || !caption) return null;

      let activeNodes = [];
      if (raw.activeNodes != null) {
        if (!Array.isArray(raw.activeNodes) || raw.activeNodes.length > MAX_NODES) return null;
        for (const nodeId of raw.activeNodes) {
          if (typeof nodeId !== 'string' || !nodeMap.has(nodeId)) return null;
        }
        activeNodes = [...new Set(raw.activeNodes)];
      }

      let activeEdges = [];
      if (raw.activeEdges != null) {
        if (!Array.isArray(raw.activeEdges) || raw.activeEdges.length > MAX_EDGES) return null;
        for (const key of raw.activeEdges) {
          if (typeof key !== 'string' || !edgeKeys.has(key)) return null;
        }
        activeEdges = [...new Set(raw.activeEdges)];
      }

      let metrics;
      if (raw.metrics != null) {
        if (!record(raw.metrics)) return null;
        metrics = {};
        for (const [nodeId, value] of Object.entries(raw.metrics)) {
          const cleanValue = plain(value, MAX_METRIC);
          if (!nodeMap.has(nodeId) || !cleanValue) return null;
          metrics[nodeId] = cleanValue;
        }
        if (!Object.keys(metrics).length) metrics = undefined;
      }

      let kpis;
      if (raw.kpis != null) {
        if (!Array.isArray(raw.kpis) || raw.kpis.length > MAX_KPIS) return null;
        kpis = [];
        for (const item of raw.kpis) {
          if (!record(item)) return null;
          const kLabel = plain(item.label, MAX_KPI_LABEL);
          const kValue = plain(item.value, MAX_METRIC);
          if (!kLabel || !kValue) return null;
          kpis.push({ label: kLabel, value: kValue });
        }
        if (!kpis.length) kpis = undefined;
      }

      seenViews.add(id);
      views.push({
        id,
        label,
        caption,
        activeNodes,
        activeEdges,
        ...(metrics && { metrics }),
        ...(kpis && { kpis }),
      });
    }
  }

  return {
    title,
    ...(subtitle && { subtitle }),
    nodes: [...nodeMap.values()],
    edges,
    ...(views.length && { views }),
  };
}

export const LESSON_DASHBOARD_PROMPT = `## Interactive multi-node dashboard (#699)
Use a "dashboard" visual when the concept involves multiple interacting nodes or stages — such as a feedback loop, causal graph, neural/distributed architecture, economic or biological pathway, protocol, or game tree — so the learner can inspect nodes and step through system states.
Dashboard fields:
- title: short plain-text title (at most ${MAX_TITLE} characters).
- subtitle (optional): one plain-text line (at most ${MAX_SUBTITLE} characters).
- nodes: ${MIN_NODES} to ${MAX_NODES} objects, each { "id":"sensor", "label":"Sensor", "role":"input", "summary":"Plain-English explanation of what this node does (<= ${MAX_NODE_SUMMARY} chars).", "metric":"21 °C" (optional), "x":18, "y":50 }.
  - role is one of: "input", "process", "decision", "output", "hub", "store".
  - Place nodes cleanly on a 0–100 canvas (x in 12..88, y in 18..82) with clear spacing so labels never overlap.
- edges: ${MIN_EDGES} to ${MAX_EDGES} directed links, each { "from":"nodeId", "to":"otherNodeId", "label":"signal" (optional, <= ${MAX_EDGE_LABEL} chars), "polarity":"neutral"|"positive"|"negative" }.
- views (optional, strongly recommended): 2 to ${MAX_VIEWS} named states or walkthrough steps, each { "id":"steady", "label":"Steady state", "caption":"One-line explanation of what happens in this state.", "activeNodes":["id1","id2"], "activeEdges":["id1->id2"], "metrics":{"id1":"21 °C"}, "kpis":[{"label":"Error","value":"0.0 °C"}] }.`;
