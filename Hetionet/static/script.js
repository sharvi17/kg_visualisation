const state = {
  mode: 'hetionet',
  cy: null,
  disease: null,
  diseases: [],
  graph: null,
  diseaseGraph: null,
  nodeLevels: new Map(),
  levelCounts: new Map(),
  levelTypeCounts: new Map(),
  expandedNodes: new Set(),
  pathMode: false,
  diseaseRevealStage: 0,
  diseaseLoadSequence: 0,
  nodeDetailsSequence: 0,
  gm1LoadSequence: 0,
  gm1Graph: null,
  gm1View: 'candidates',
  gm1Limit: 5,
};

const LEVEL_COLORS = [
  '#6f86a6', '#20a4a8', '#e58d35', '#8e6ccf',
  '#d45d79', '#4b9b68', '#5686d8', '#bd8a32',
];

const NODE_TYPE_PRIORITY = [
  'Disease',
  'Gene',
  'Compound',
  'Symptom',
  'Anatomy',
  'Biological Process',
  'Cellular Component',
  'Molecular Function',
  'Pathway',
  'Side Effect',
];

const diseaseList = document.getElementById('diseaseList');
const diseaseSearch = document.getElementById('diseaseSearch');
const selectedDiseaseName = document.getElementById('selectedDiseaseName');
const graphStatus = document.getElementById('graphStatus');
const dismissedTourTips = new Set();

function hideProductTour() {
  document.querySelectorAll('.tour-tip').forEach(tip => tip.classList.add('hidden'));
}

function positionProductTour() {
  if (!state.cy || state.mode !== 'hetionet') return;

  const graph = document.getElementById('graph');
  const graphBounds = graph.getBoundingClientRect();
  const rootNode = state.disease && state.cy.getElementById(state.disease.disease_id);
  const anchors = {
    tourReveal: document.getElementById('stepRevealButton'),
    tourInfo: document.querySelector('.info-panel .panel-heading'),
    tourNode: rootNode && rootNode.length
      ? (() => {
        const bounds = rootNode.renderedBoundingBox({ includeLabels: false });
        const right = graphBounds.left + bounds.x2;
        const centerY = graphBounds.top + (bounds.y1 + bounds.y2) / 2;
        return {
          getBoundingClientRect: () => ({
            left: right,
            right,
            top: centerY,
            bottom: centerY,
            width: 0,
            height: 0,
          }),
        };
      })()
      : null,
  };

  Object.entries(anchors).forEach(([tipId, anchor]) => {
    const tip = document.getElementById(tipId);
    if (dismissedTourTips.has(tipId) || !anchor || anchor.classList?.contains('hidden')) {
      tip.classList.add('hidden');
      return;
    }

    tip.classList.remove('hidden');
    const anchorBounds = anchor.getBoundingClientRect();
    const tipBounds = tip.getBoundingClientRect();
    const placement = tip.dataset.placement;
    const proposedLeft = tipId === 'tourReveal'
      ? anchorBounds.left - 4
      : placement === 'below' ? anchorBounds.left + 8 : anchorBounds.right + 12;
    const proposedTop = tipId === 'tourReveal'
      ? Math.max(anchorBounds.bottom + 12, graphBounds.top + 12)
      : placement === 'below'
        ? anchorBounds.bottom + 8
        : anchorBounds.top + anchorBounds.height / 2 - 22;
    const left = Math.max(12, Math.min(proposedLeft, window.innerWidth - tipBounds.width - 12));
    const top = Math.max(12, Math.min(proposedTop, window.innerHeight - tipBounds.height - 12));
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  });
}

function showProductTour() {
  positionProductTour();
}

async function loadJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    const errorPayload = await response.json().catch(() => null);
    const message = typeof errorPayload?.error === 'string'
      ? errorPayload.error
      : `${response.status} ${response.statusText}`;
    throw new Error(message);
  }
  return response.json();
}

function nodeStyle(type) {
  return {
    Disease: '#e64c68',
    Gene: '#2e86de',
    Compound: '#7a4fd0',
    Symptom: '#e58d35',
  }[type] || '#21a179';
}

function createNodeElement(node, level, position) {
  const element = { data: { ...node.data } };
  const nodeLevel = registerNode(node.data.id, level);
  element.data.displayLabel = `N${nodeLevel.index} L${nodeLevel.level}\n${node.data.label}`;
  element.position = position || layeredPosition(node.data.type, level);
  if (node.data.predictions && node.data.predictions.length) {
    element.classes = node.data.prediction_tiers.includes('Tier A')
      ? 'predicted predicted-tier-a'
      : 'predicted predicted-tier-b';
  }
  return element;
}

function registerNode(nodeId, level) {
  if (state.nodeLevels.has(nodeId)) return state.nodeLevels.get(nodeId);
  const index = (state.levelCounts.get(level) || 0) + 1;
  state.levelCounts.set(level, index);
  const position = { level, index };
  state.nodeLevels.set(nodeId, position);
  return position;
}

function layeredPosition(type, level) {
  const key = `${level}:${type}`;
  const index = (state.levelTypeCounts.get(key) || 0) + 1;
  state.levelTypeCounts.set(key, index);
  const columns = 5;
  const column = (index - 1) % columns;
  const row = Math.floor((index - 1) / columns);
  const lanes = { Symptom: 90, Gene: 230, Compound: 370, Disease: 550 };
  const y = (lanes[type] || 650) + row * 64;
  const x = level === 1 ? 120 + column * 105 : 300 + (level - 2) * 600 + column * 105;
  return { x, y };
}

function initCytoscape(rootNode) {
  if (state.cy) state.cy.destroy();
  state.nodeLevels.clear();
  state.levelCounts.clear();
  state.levelTypeCounts.clear();
  state.expandedNodes.clear();
  state.pathMode = false;

  const rootElement = createNodeElement(rootNode, 1, { x: 120, y: 300 });
  state.cy = cytoscape({
    container: document.getElementById('graph'),
    elements: [rootElement],
    style: [
      {
        selector: 'node',
        style: {
          'background-color': ele => nodeStyle(ele.data('type')),
          'label': 'data(displayLabel)',
          'color': '#17324d',
          'text-valign': 'bottom',
          'text-halign': 'center',
          'text-margin-y': 7,
          'font-size': '9px',
          'width': 38,
          'height': 38,
          'border-width': 2,
          'border-color': '#fff',
          'text-wrap': 'wrap',
          'text-max-width': '130px',
        },
      },
      { selector: 'node[type="Disease"]', style: { 'width': 48, 'height': 48, 'font-size': '10px', 'font-weight': 'bold' } },
      { selector: 'node[type="Compound"]', style: { 'shape': 'diamond', 'width': 36, 'height': 36 } },
      { selector: 'node[type="Symptom"]', style: { 'shape': 'round-rectangle', 'width': 42, 'height': 30 } },
      { selector: 'node.predicted-tier-a', style: { 'background-color': '#f0a43b', 'border-color': '#a76100', 'border-width': 4 } },
      { selector: 'node.predicted-tier-b', style: { 'background-color': '#2bb5a5', 'border-color': '#087c72', 'border-width': 4 } },
      {
        selector: 'edge',
        style: {
          'curve-style': 'bezier',
          'width': 2,
          'line-color': ele => ele.data('levelColor') || '#aebfd0',
          'target-arrow-color': ele => ele.data('levelColor') || '#aebfd0',
          'target-arrow-shape': 'triangle',
          'label': 'data(relation)',
          'font-size': '8px',
          'color': '#58718b',
          'text-background-color': '#fff',
          'text-background-opacity': .88,
          'text-background-padding': '2px',
        },
      },
      { selector: 'edge.prediction', style: { 'line-style': 'dashed', 'width': 4, 'label': 'data(prediction_tier)' } },
      { selector: 'edge.prediction-tier-a', style: { 'line-color': '#d98616', 'target-arrow-color': '#d98616' } },
      { selector: 'edge.prediction-tier-b', style: { 'line-color': '#168f83', 'target-arrow-color': '#168f83' } },
      { selector: 'edge.path-edge', style: { 'width': 3, 'z-index': 10 } },
      { selector: 'node.highlight', style: { 'border-width': 4, 'border-color': '#ffb703' } },
      { selector: 'edge.highlight', style: { 'line-color': '#ff8c00', 'target-arrow-color': '#ff8c00', 'width': 5, 'z-index': 999 } },
      { selector: 'node:selected', style: { 'border-width': 4, 'border-color': '#102a43' } },
    ],
    layout: { name: 'preset', fit: true, padding: 35 },
  });

  bindGraphEvents();
}

function bindGraphEvents() {
  state.cy.on('pan zoom', positionProductTour);
  state.cy.on('tap', 'node', event => {
    const nodeId = event.target.id();
    if (state.pathMode) {
      showNodeDetails(nodeId);
    } else if (event.target.data('is_prediction')) {
      revealPredictedDrug(nodeId);
    } else if (state.diseaseGraph && nodeId === state.disease?.disease_id) {
      showNodeDetails(nodeId);
      revealNextDiseaseStage();
    } else {
      expandNode(nodeId);
      showNodeDetails(nodeId);
    }
  });
  state.cy.on('tap', 'edge', event => showEdgeDetails(event.target.data()));
}

async function renderDiseaseList() {
  const diseases = await loadJson('/api/diseases');
  state.diseases = diseases;
  document.getElementById('diseaseCountBadge').textContent = diseases.length;
  renderDiseaseButtons(diseases);
}

function renderDiseaseButtons(diseases) {
  diseaseList.innerHTML = '';
  diseases.forEach(disease => {
    const button = document.createElement('button');
    button.className = 'disease-item';
    button.dataset.name = `${disease.disease_name} ${disease.original_disease_name || ''} ${disease.intended_genes || ''}`.toLowerCase();
    button.innerHTML = `<strong>${escapeHtml(disease.disease_name)}</strong><small>${disease.associated_genes_found || 0} genes • ${disease.associated_symptoms_found || 0} symptoms • ${disease.predicted_drugs_found || 0} predictions</small>`;
    button.onclick = () => selectDisease(disease);
    diseaseList.appendChild(button);
  });
}

diseaseSearch.addEventListener('input', () => {
  const query = diseaseSearch.value.toLowerCase();
  diseaseList.querySelectorAll('.disease-item').forEach(button => {
    button.hidden = query && !button.dataset.name.includes(query);
  });
});

async function selectDisease(disease) {
  const loadSequence = ++state.diseaseLoadSequence;
  state.nodeDetailsSequence += 1;
  hideProductTour();
  state.disease = disease;
  selectedDiseaseName.textContent = disease.disease_name;
  diseaseList.querySelectorAll('.disease-item').forEach(button => {
    button.classList.toggle('active', button.dataset.name.includes(disease.disease_name.toLowerCase()));
  });
  state.graph = null;
  state.diseaseGraph = null;
  state.diseaseRevealStage = 0;
  state.pathMode = false;
  document.getElementById('stepRevealButton').classList.add('hidden');
  if (state.cy) {
    state.cy.destroy();
    state.cy = null;
  }
  document.getElementById('pathDrawer').classList.add('hidden');
  document.getElementById('nodeDetails').innerHTML = '<p class="empty-state">Loading disease information...</p>';
  document.getElementById('predictionList').innerHTML = '<p class="empty-state">Loading predictions...</p>';
  graphStatus.textContent = `Loading ${disease.disease_name}...`;

  let graph;
  let predictions;
  try {
    [graph, predictions] = await Promise.all([
      loadJson(`/api/graph/${encodeURIComponent(disease.disease_id)}`),
      loadJson(`/api/predictions/${encodeURIComponent(disease.disease_id)}`),
    ]);
  } catch (error) {
    if (loadSequence === state.diseaseLoadSequence) {
      graphStatus.textContent = `Could not load ${disease.disease_name}: ${error.message}`;
      document.getElementById('nodeDetails').innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
      document.getElementById('predictionList').innerHTML = '<p class="empty-state">Predictions could not be loaded.</p>';
    }
    return;
  }
  if (loadSequence !== state.diseaseLoadSequence) return;

  renderPredictions(predictions);
  state.graph = graph;
  state.diseaseGraph = graph;
  const root = graph.nodes.find(node => node.data.id === disease.disease_id);
  initCytoscape(root);
  updateStepRevealButton();
  document.getElementById('pathDrawer').classList.add('hidden');
  document.getElementById('nodeDetails').innerHTML = '<p class="empty-state">Click a graph node to inspect its metadata and relationships.</p>';
  graphStatus.textContent = `${disease.disease_name} is shown. Click → to reveal symptoms, genes, Tier A links, then Tier B predictions.`;
  requestAnimationFrame(showProductTour);
}

function addNode(node, level, position) {
  if (state.cy.getElementById(node.data.id).length) return;
  state.cy.add(createNodeElement(node, level, position));
}

const DISEASE_REVEAL_STAGES = [
  'Symptoms',
  'Genes',
  'Tier A compounds',
  'Tier B predictions',
];

function updateStepRevealButton() {
  const button = document.getElementById('stepRevealButton');
  const nextStage = DISEASE_REVEAL_STAGES[state.diseaseRevealStage];
  const visible = Boolean(state.disease && state.diseaseGraph && !state.pathMode && state.mode === 'hetionet');
  button.classList.toggle('hidden', !visible);
  button.disabled = !visible || !nextStage;
  const label = nextStage ? `Reveal ${nextStage.toLowerCase()}` : 'All disease graph stages are visible';
  button.setAttribute('aria-label', label);
  button.title = label;
}

function revealNextDiseaseStage() {
  if (!state.diseaseGraph || !state.cy || state.pathMode || state.diseaseRevealStage >= DISEASE_REVEAL_STAGES.length) return;

  const stage = ++state.diseaseRevealStage;
  const stageName = DISEASE_REVEAL_STAGES[stage - 1];
  const diseaseId = state.disease.disease_id;
  const graphNodes = new Map(state.graph.nodes.map(node => [node.data.id, node]));
  let edgesToReveal = [];
  if (stage === 1 || stage === 2) {
    const nodeType = stage === 1 ? 'Symptom' : 'Gene';
    edgesToReveal = state.graph.edges.filter(edge => {
      if (edge.data.source !== diseaseId && edge.data.target !== diseaseId) return false;
      const neighborId = edge.data.source === diseaseId ? edge.data.target : edge.data.source;
      return graphNodes.get(neighborId)?.data.type === nodeType;
    });
  } else if (stage === 3) {
    const diseaseGeneIds = new Set(
      state.graph.edges
        .filter(edge => edge.data.source === diseaseId || edge.data.target === diseaseId)
        .map(edge => edge.data.source === diseaseId ? edge.data.target : edge.data.source)
        .filter(nodeId => graphNodes.get(nodeId)?.data.type === 'Gene'),
    );
    const tierAIds = new Set(
      state.graph.nodes
        .filter(node => node.data.predictions?.some(prediction => prediction.tier_label === 'Tier A'))
        .map(node => node.data.id),
    );
    const geneRelations = new Set(['CbG', 'CdG', 'CuG']);
    edgesToReveal = state.graph.edges.filter(edge =>
      tierAIds.has(edge.data.source)
      && diseaseGeneIds.has(edge.data.target)
      && geneRelations.has(edge.data.relation));
  } else {
    edgesToReveal = state.graph.edges.filter(edge =>
      edge.data.is_prediction && edge.data.prediction_tier === 'Tier B');
  }

  edgesToReveal.forEach(edge => {
    const sourceNode = graphNodes.get(edge.data.source);
    const targetNode = graphNodes.get(edge.data.target);
    if (!sourceNode || !targetNode) return;

    let nodeLevel = 2;
    if (stage === 3) {
      nodeLevel = (state.nodeLevels.get(edge.data.target)?.level || 2) + 1;
    }
    addNode(sourceNode, nodeLevel);
    addNode(targetNode, nodeLevel);
    const sourceLevel = state.nodeLevels.get(edge.data.source)?.level || nodeLevel;
    const targetLevel = state.nodeLevels.get(edge.data.target)?.level || nodeLevel;
    addGraphEdge(edge, Math.max(sourceLevel, targetLevel));
  });

  state.cy.fit(state.cy.nodes(), 45);
  updateStepRevealButton();
  const stageItem = [
    'symptom link',
    'gene link',
    'Tier A gene link',
    'Tier B prediction',
  ][stage - 1];
  graphStatus.textContent = edgesToReveal.length
    ? `Showing ${edgesToReveal.length} ${stageItem}${edgesToReveal.length === 1 ? '' : 's'}.`
    : `No ${stageName.toLowerCase()} are available for this disease. Click → for the next stage.`;
}

function addGraphEdge(edge, level) {
  if (state.cy.getElementById(edge.data.id).length) return;
  const levelColor = LEVEL_COLORS[(level - 1) % LEVEL_COLORS.length];
  const classes = [
    edge.data.is_prediction ? 'prediction' : '',
    (edge.data.prediction_tier === 'Tier A' || edge.data.candidate_tier === 'Tier A') ? 'prediction-tier-a' : '',
    (edge.data.prediction_tier === 'Tier B' || edge.data.candidate_tier === 'Tier B') ? 'prediction-tier-b' : '',
    edge.data.is_path_edge ? 'path-edge' : '',
  ].filter(Boolean).join(' ');
  state.cy.add({
    data: { ...edge.data, graphLevel: level, levelColor },
    classes,
  });
}

function selectRepresentativeNodes(items, limit = 10) {
  const grouped = new Map();
  const seenIds = new Set();
  items.forEach(item => {
    const data = item.data || item;
    const id = data.id;
    if (!id || seenIds.has(id)) return;
    seenIds.add(id);
    const type = data.type || data.kind || 'Unknown';
    if (!grouped.has(type)) grouped.set(type, []);
    grouped.get(type).push(item);
  });

  const types = [...grouped.keys()].sort((left, right) => {
    const leftPriority = NODE_TYPE_PRIORITY.indexOf(left);
    const rightPriority = NODE_TYPE_PRIORITY.indexOf(right);
    const leftOrder = leftPriority === -1 ? NODE_TYPE_PRIORITY.length : leftPriority;
    const rightOrder = rightPriority === -1 ? NODE_TYPE_PRIORITY.length : rightPriority;
    return leftOrder - rightOrder || left.localeCompare(right);
  });
  types.forEach(type => grouped.get(type).sort((left, right) => {
    const leftData = left.data || left;
    const rightData = right.data || right;
    const leftName = leftData.label || leftData.name || leftData.id;
    const rightName = rightData.label || rightData.name || rightData.id;
    return String(leftName).localeCompare(String(rightName));
  }));

  const selected = [];
  for (let index = 0; index < 2 && selected.length < limit; index += 1) {
    let foundAtIndex = false;
    for (const type of types) {
      const item = grouped.get(type)[index];
      if (!item) continue;
      selected.push(item);
      foundAtIndex = true;
      if (selected.length === limit) break;
    }
    if (!foundAtIndex) break;
  }
  return selected;
}

function expandNode(nodeId) {
  if (!state.graph || !state.cy || state.expandedNodes.has(nodeId)) return;
  const current = state.cy.getElementById(nodeId);
  if (!current.length) return;

  const currentLevel = state.nodeLevels.get(nodeId).level;
  const graphNodes = new Map(state.graph.nodes.map(node => [node.data.id, node]));
  const incident = state.graph.edges.filter(edge => edge.data.source === nodeId || edge.data.target === nodeId);
  const neighborsById = new Map();
  incident.forEach(edge => {
    const neighborId = edge.data.source === nodeId ? edge.data.target : edge.data.source;
    const neighbor = graphNodes.get(neighborId);
    if (neighbor) neighborsById.set(neighborId, neighbor);
  });
  const selectedNeighbors = selectRepresentativeNodes([...neighborsById.values()]);
  const selectedIds = new Set(selectedNeighbors.map(node => node.data.id));
  const currentPosition = current.position();
  const neighborRows = Math.min(selectedNeighbors.length, 5);
  const firstRowY = currentPosition.y - ((neighborRows - 1) * 110) / 2;
  selectedNeighbors.forEach((node, index) => {
    const column = Math.floor(index / 5);
    const row = index % 5;
    addNode(node, currentLevel + 1, {
      x: currentPosition.x + 330 + column * 190,
      y: firstRowY + row * 110,
    });
  });

  const representativeEdges = new Map();
  incident.forEach(edge => {
    const neighborId = edge.data.source === nodeId ? edge.data.target : edge.data.source;
    if (!selectedIds.has(neighborId) || representativeEdges.has(neighborId)) return;
    const sourcePosition = state.nodeLevels.get(edge.data.source);
    const targetPosition = state.nodeLevels.get(edge.data.target);
    if (!sourcePosition || !targetPosition) return;
    const edgeLevel = Math.max(sourcePosition.level, targetPosition.level);
    representativeEdges.set(neighborId, { edge, edgeLevel });
  });
  representativeEdges.forEach(({ edge, edgeLevel }) => {
    addGraphEdge(edge, edgeLevel);
  });

  state.expandedNodes.add(nodeId);
  state.cy.fit(state.cy.nodes(), 45);
  const count = neighborsById.size;
  graphStatus.textContent = count
    ? `Expanded ${current.data('label')}: showing ${selectedNeighbors.length} of ${count} connected nodes, balanced across node types.`
    : `${current.data('label')} has no additional extracted relationships.`;
}

async function showNodeDetails(nodeId) {
  const detailsSequence = ++state.nodeDetailsSequence;
  const detail = await loadJson(`/api/node/${encodeURIComponent(nodeId)}`);
  if (detailsSequence !== state.nodeDetailsSequence) return;
  const node = detail.node;
  const selectedConnections = selectRepresentativeNodes(detail.connected_nodes);
  const connections = selectedConnections.map(item => {
    const properties = Object.entries(item.properties || {})
      .filter(([key, value]) => !['source', 'target', 'relation', 'relation_abbreviation', 'relation_meaning'].includes(key) && value !== null && value !== '')
      .map(([key, value]) => `${key}: ${value}`)
      .join(' • ');
    return `<li><strong>${escapeHtml(item.name)}</strong><span>— ${escapeHtml(item.relationship)}: ${escapeHtml(item.meaning)} (${item.direction})${properties ? `<br>${escapeHtml(properties)}` : ''}</span></li>`;
  }).join('');
  const predictions = detail.predictions.map(prediction => `
    <li>${escapeHtml(prediction.tier_label)} prediction for ${escapeHtml(prediction.disease_name)}; GNN ${escapeHtml(String(prediction.gnn_score))}, combined ${escapeHtml(String(prediction.combined))}</li>`).join('');
  const metadataRows = Object.entries(node)
    .filter(([key, value]) => !['id', 'name', 'kind'].includes(key) && value !== null && value !== '')
    .map(([key, value]) => `<div class="detail-row"><strong>${escapeHtml(key.replace(/_/g, ' '))}</strong><span>${escapeHtml(String(value))}</span></div>`)
    .join('');

  document.getElementById('nodeDetails').innerHTML = `
    <h3 class="detail-name">${escapeHtml(node.name || node.id)}</h3>
    <span class="detail-type">${escapeHtml(node.kind || 'Unknown')}</span>
    <section class="node-summary">
      <h4>About this ${escapeHtml((node.kind || 'node').toLowerCase())}</h4>
      <p id="nodeSummaryContent" class="summary-loading">Generating a disease-context summary...</p>
      <small>AI-generated overview; not medical advice.</small>
    </section>
    <div class="detail-grid">
      <div class="detail-row"><strong>Node ID</strong><span>${escapeHtml(node.id)}</span></div>
      ${metadataRows}
      <div class="detail-row"><strong>Relationships</strong><span>${escapeHtml(detail.relationships.join(', ') || 'None')}</span></div>
    </div>
    ${predictions ? `<h4>Predicted drug candidate</h4><ul class="connected-list">${predictions}</ul>` : ''}
    <h4>Connected nodes (${selectedConnections.length} of ${new Set(detail.connected_nodes.map(item => item.id)).size})</h4>
    <ul class="connected-list">${connections || '<li>No extracted connections</li>'}</ul>`;

  await loadNodeSummary(nodeId, state.disease?.disease_id, detailsSequence);
}

async function loadNodeSummary(nodeId, diseaseId, detailsSequence) {
  const summaryElement = document.getElementById('nodeSummaryContent');
  if (!summaryElement) return;
  const query = diseaseId ? `?disease_id=${encodeURIComponent(diseaseId)}` : '';
  try {
    const result = await loadJson(`/api/node-summary/${encodeURIComponent(nodeId)}${query}`);
    if (detailsSequence !== state.nodeDetailsSequence) return;
    summaryElement.textContent = result.summary;
    summaryElement.classList.remove('summary-loading');
  } catch (error) {
    if (detailsSequence !== state.nodeDetailsSequence) return;
    summaryElement.textContent = `Summary unavailable: ${error.message} See the README's Groq API setup instructions.`;
    summaryElement.classList.remove('summary-loading');
    summaryElement.classList.add('summary-error');
  }
}

function showEdgeDetails(edge) {
  state.nodeDetailsSequence += 1;
  const metadata = Object.entries(edge)
    .filter(([key, value]) => ![
      'id', 'source', 'target', 'relation', 'relation_meaning', 'relation_abbreviation',
      'graphLevel', 'levelColor', 'is_prediction', 'candidate_tier', 'stored_source', 'stored_target',
      'is_reversed_for_path', 'is_path_edge', 'path_step',
    ].includes(key) && value !== null && value !== '')
    .map(([key, value]) => `<div class="detail-row"><strong>${escapeHtml(key.replace(/_/g, ' '))}</strong><span>${escapeHtml(String(value))}</span></div>`)
    .join('');
  document.getElementById('nodeDetails').innerHTML = `
    <h3 class="detail-name">Relationship: ${escapeHtml(edge.relation)}</h3>
    <div class="detail-grid">
      <div class="detail-row"><strong>Source</strong><span>${escapeHtml(edge.source)}</span></div>
      <div class="detail-row"><strong>Target</strong><span>${escapeHtml(edge.target)}</span></div>
      <div class="detail-row"><strong>Meaning</strong><span>${escapeHtml(edge.relation_meaning || 'Relationship meaning not available')}</span></div>
      ${edge.candidate_tier ? `<div class="detail-row"><strong>Candidate tier</strong><span>${escapeHtml(edge.candidate_tier)}; relationship data is from the supplied graph.</span></div>` : ''}
      ${edge.is_reversed_for_path ? `<div class="detail-row"><strong>Stored direction</strong><span>${escapeHtml(edge.stored_source)} → ${escapeHtml(edge.stored_target)} (reoriented for path display)</span></div>` : ''}
      ${edge.is_prediction ? '<div class="detail-row"><strong>Evidence status</strong><span>Prediction only; not an established graph edge</span></div>' : ''}
      ${metadata}
    </div>`;
}

function renderPredictions(predictions) {
  const container = document.getElementById('predictionList');
  if (!predictions.length) {
    container.innerHTML = '<p class="empty-state">No drug predictions are available for this disease.</p>';
    return;
  }
  container.innerHTML = predictions.map((prediction, index) => {
    const detailsId = `prediction-details-${index}`;
    const priorDiseases = prediction.prior_disease_associations.length
      ? `<ul class="prior-disease-list">${prediction.prior_disease_associations.map(item => `<li>${escapeHtml(item.disease_name)} <small>(${escapeHtml(item.meaning)})</small></li>`).join('')}</ul>`
      : '<p class="empty-state">No prior disease-treatment/palliation edge found in the supplied graph.</p>';
    return `
      <article class="prediction-card ${prediction.tier_label === 'Tier A' ? 'tier-a' : 'tier-b'}">
        <button class="prediction-name" type="button" aria-expanded="false" aria-controls="${detailsId}">
          ${escapeHtml(prediction.drug_name || prediction.drug_id)}
        </button>
        <div id="${detailsId}" class="prediction-details" hidden>
          <span class="tier-label">${escapeHtml(prediction.tier_label)} • #${escapeHtml(String(prediction.rank))} predicted</span>
          <div class="score">GNN score: ${escapeHtml(String(prediction.gnn_score))} · percentile: ${escapeHtml(String(prediction.gnn_pct))}</div>
          <div>Combined score: ${escapeHtml(String(prediction.combined))} · evidence: ${escapeHtml(String(prediction.ev_total))}</div>
          <details class="prior-diseases">
            <summary>Prior disease links (${prediction.prior_disease_associations.length})</summary>
            ${priorDiseases}
          </details>
          <p class="prediction-context">${prediction.supporting_path_count ? `${prediction.supporting_path_count} existing gene/compound path(s)` : 'No direct disease-gene-compound path for this candidate.'}</p>
          <button class="trace-path-button" data-drug="${escapeAttr(prediction.drug_id)}">Trace focused path</button>
        </div>
      </article>`;
  }).join('');
  container.querySelectorAll('.prediction-name').forEach(button => {
    button.onclick = () => {
      const percentile = document.getElementById(button.getAttribute('aria-controls'));
      const isExpanded = button.getAttribute('aria-expanded') === 'true';
      button.setAttribute('aria-expanded', String(!isExpanded));
      percentile.hidden = isExpanded;
    };
  });
  container.querySelectorAll('.trace-path-button').forEach(button => {
    button.onclick = () => revealPredictedDrug(button.dataset.drug);
  });
}

async function revealPredictedDrug(drugId) {
  if (!state.disease) return;
  try {
    const path = await loadJson(`/api/repurposing-path?disease_id=${encodeURIComponent(state.disease.disease_id)}&drug_id=${encodeURIComponent(drugId)}`);
    displayFocusedPath(path);
  } catch (error) {
    graphStatus.textContent = `Could not load a focused path: ${error.message}`;
  }
}

async function showPaths() {
  if (!state.disease || !state.diseaseGraph) return;
  const paths = await loadJson(`/api/paths/${encodeURIComponent(state.disease.disease_id)}`);
  const drawer = document.getElementById('pathDrawer');
  const list = document.getElementById('pathList');
  drawer.classList.remove('hidden');
  if (!paths.length) {
    list.innerHTML = '<p class="empty-state" style="padding:12px">No complete disease-to-gene-to-compound paths were extracted. Other available graph relationships can still be explored by clicking nodes.</p>';
    return;
  }
  list.innerHTML = paths.map((path, index) => `
    <button class="path-card" data-index="${index}" data-gene="${escapeAttr(path.gene_id)}" data-compound="${escapeAttr(path.compound_id)}">
      <strong>${escapeHtml(path.disease_name)} → ${escapeHtml(path.gene_name)} → ${escapeHtml(path.compound_name)}</strong>
      <small>${escapeHtml(path.path_relationship_meanings || path.path_relationships)} • ${escapeHtml(path.relationship_meaning || path.relationship)}</small>
    </button>`).join('');
  list.querySelectorAll('.path-card').forEach(card => card.onclick = () => highlightPath(card));
}

function highlightPath(card) {
  document.querySelectorAll('.path-card').forEach(item => item.classList.remove('active'));
  card.classList.add('active');
  const geneId = card.dataset.gene;
  const compoundId = card.dataset.compound;
  const diseaseId = state.disease.disease_id;
  const ids = [diseaseId, geneId, compoundId];
  const graphNodes = new Map(state.diseaseGraph.nodes.map(node => [node.data.id, node]));
  const nodes = ids.map(id => graphNodes.get(id)).filter(Boolean);
  const edges = [];
  for (let index = 0; index < ids.length - 1; index += 1) {
    const fromId = ids[index];
    const toId = ids[index + 1];
    const matches = state.diseaseGraph.edges.filter(edge =>
      (edge.data.source === fromId && edge.data.target === toId)
      || (edge.data.source === toId && edge.data.target === fromId));
    matches.forEach(edge => edges.push(orientPathEdge(edge, fromId, toId, index + 1)));
  }
  displayFocusedPath({
    nodes,
    edges,
    path_nodes: ids,
    path_type: 'disease-gene-compound',
    message: 'Showing only the selected disease → gene → compound path.',
  });
}

function orientPathEdge(edge, fromId, toId, step) {
  const data = { ...edge.data };
  const storedSource = data.source;
  const storedTarget = data.target;
  data.id = `path|${step}|${data.id}`;
  data.source = fromId;
  data.target = toId;
  data.stored_source = storedSource;
  data.stored_target = storedTarget;
  data.is_path_edge = true;
  data.is_reversed_for_path = storedSource !== fromId || storedTarget !== toId;
  data.path_step = step;
  return { data };
}

function focusedPathPositions(path) {
  const positions = new Map();
  if (!path.disease_associations) return positions;

  const routeCount = Math.max(path.disease_associations.length, 1);
  const centerY = 100 + ((routeCount - 1) * 62) / 2;
  positions.set(path.disease_id, { x: 100, y: centerY });

  path.primary_gene_ids.forEach((geneId, index) => {
    positions.set(geneId, {
      x: 250,
      y: centerY + (index - (path.primary_gene_ids.length - 1) / 2) * 60,
    });
  });
  positions.set(path.drug_id, { x: 400, y: centerY });

  path.disease_associations.forEach((association, index) => {
    const rowY = 100 + index * 62;
    if (association.gene_path) {
      positions.set(association.gene_path.gene_id, { x: 550, y: rowY });
    }
    positions.set(association.disease_id, {
      x: association.gene_path ? 700 : 550,
      y: rowY,
    });
    association.symptoms.forEach((symptom, symptomIndex) => {
      positions.set(symptom.id, {
        x: 850 + symptomIndex * 72,
        y: rowY,
      });
    });
  });
  return positions;
}

function displayFocusedPath(path) {
  if (!path.nodes.length) return;
  state.nodeDetailsSequence += 1;
  const detailsSequence = state.nodeDetailsSequence;
  state.graph = { nodes: path.nodes, edges: path.edges };
  initCytoscape(path.nodes[0]);
  state.pathMode = true;
  updateStepRevealButton();
  const positions = focusedPathPositions(path);
  path.nodes.slice(1).forEach((node, index) => {
    const level = path.node_levels?.[node.data.id] || index + 2;
    const position = positions.get(node.data.id) || { x: 120 + (index + 1) * 180, y: 300 };
    addNode(node, level, position);
  });
  path.edges.forEach((edge, index) => {
    const level = path.node_levels
      ? Math.max(path.node_levels[edge.data.source] || 1, path.node_levels[edge.data.target] || 1)
      : index + 2;
    addGraphEdge(edge, level);
  });
  state.cy.fit(state.cy.elements(), 55);
  document.getElementById('pathDrawer').classList.add('hidden');
  const associations = path.disease_associations || [];
  const associationDetails = associations.map(association => {
    const directLinks = association.prior_relationships
      .map(item => item.meaning)
      .filter(Boolean)
      .join('; ');
    const geneRoute = association.gene_path
      ? `Via ${escapeHtml(association.gene_path.gene_name)}: ${escapeHtml(association.gene_path.compound_relationship_meaning)} → ${escapeHtml(association.gene_path.disease_relationship_meaning)}.`
      : 'No gene-mediated route found in the supplied graph.';
    const additionalGeneRoutes = (association.gene_routes || []).slice(1);
    const otherRoutes = additionalGeneRoutes.length
      ? `<details class="other-gene-routes">
          <summary>${additionalGeneRoutes.length} additional gene route(s)</summary>
          <ul>${additionalGeneRoutes.map(route => `<li>Via ${escapeHtml(route.gene_name)}: ${escapeHtml(route.compound_relationship_meaning)} → ${escapeHtml(route.disease_relationship_meaning)}.</li>`).join('')}</ul>
        </details>`
      : '';
    const symptomList = association.symptoms.length
      ? `Symptoms in graph: ${association.symptoms.map(item => escapeHtml(item.name)).join(', ')}.`
      : 'No symptom links supplied for this disease.';
    return `<li>
      <strong>${escapeHtml(association.disease_name)}</strong>
      <small>${escapeHtml(directLinks || 'Graph-connected disease context.')}</small>
      <small>${geneRoute}</small>
      ${otherRoutes}
      <small>${symptomList}</small>
    </li>`;
  }).join('');
  const pathNames = (path.target_path || path.nodes.map(node => node.data.label))
    .map(escapeHtml)
    .join(' → ');
  const resetMessage = associations.length
    ? 'Reset to return to the expandable graph.'
    : 'Only this route is shown. Reset to return to the expandable graph.';
  const summaryNode = path.nodes.find(node => node.data.id === path.drug_id)
    || path.nodes[path.nodes.length - 1];
  document.getElementById('nodeDetails').innerHTML = `
    <h3 class="detail-name">${associations.length ? 'Focused repurposing paths' : 'Focused path'}</h3>
    <span class="detail-type">${escapeHtml(path.path_type.replace(/-/g, ' '))}</span>
    <p class="path-explanation">${escapeHtml(path.message)}</p>
    <div class="detail-row"><strong>Route</strong><span>${escapeHtml(pathNames)}</span></div>
    <section class="node-summary">
      <h4>About ${escapeHtml(summaryNode.data.label)}</h4>
      <p id="nodeSummaryContent" class="summary-loading">Generating a disease-context summary...</p>
      <small>AI-generated overview; not medical advice.</small>
    </section>
    ${associations.length ? `<h4>Prior disease associations (${associations.length})</h4><ul class="repurposing-disease-list">${associationDetails}</ul>` : ''}
    <p class="empty-state">${resetMessage}</p>`;
  loadNodeSummary(summaryNode.data.id, state.disease?.disease_id, detailsSequence);
  graphStatus.textContent = path.message;
}

function gm1Level(type) {
  return {
    Disease: 1,
    Protein: 2,
    Reaction: 3,
    Drug: 3,
    Chemical: 3,
    Metabolite: 4,
  }[type] || 5;
}

function gm1NodePosition(node, index) {
  if (node.data.type === 'Disease') return { x: 80, y: 350 };
  if (node.data.type === 'Protein') return { x: 280, y: 100 + index * 85 };
  if (node.data.type === 'Reaction') {
    return { x: 550 + (index % 2) * 25, y: 130 + Math.floor(index / 2) * 82 };
  }
  if (node.data.type === 'Metabolite') {
    return { x: 760 + (index % 3) * 80, y: 90 + Math.floor(index / 3) * 68 };
  }
  if (node.data.candidate) {
    return { x: 980 + (index % 2) * 30, y: 110 + Math.floor(index / 2) * 58 };
  }
  return { x: 1050 + (index % 3) * 80, y: 100 + Math.floor(index / 3) * 68 };
}

function initGM1Cytoscape(graph) {
  const countsByLevel = new Map();
  const countsByType = new Map();
  const nodes = graph.nodes.map(node => {
    const level = gm1Level(node.data.type);
    const levelIndex = (countsByLevel.get(level) || 0) + 1;
    countsByLevel.set(level, levelIndex);
    const typeIndex = countsByType.get(node.data.type) || 0;
    countsByType.set(node.data.type, typeIndex + 1);
    const candidatePrefix = node.data.candidate ? `#${node.data.candidate_rank} ` : '';
    const showLabel = graph.view !== 'all'
      || node.data.type === 'Disease'
      || node.data.type === 'Protein'
      || node.data.candidate;
    return {
      data: {
        ...node.data,
        level,
        displayLabel: showLabel
          ? `N${levelIndex} L${level}\n${candidatePrefix}${node.data.label}`
          : '',
      },
      position: graph.view === 'all'
        ? undefined
        : gm1NodePosition(node, typeIndex),
      classes: [
        node.data.is_context_node ? 'gm1-root' : '',
        node.data.is_ugcg ? 'ugcg-focus' : '',
        node.data.candidate ? 'gm1-candidate' : '',
      ].filter(Boolean).join(' '),
    };
  });
  const edges = graph.edges.map(edge => ({
    data: { ...edge.data },
    classes: edge.data.is_contextual
      ? 'contextual'
      : edge.data.relation === 'has_activity_against'
        ? 'activity'
        : edge.data.relation === 'inhibits'
          ? 'inhibition'
          : ['has_input', 'has_output', 'catalyzes'].includes(edge.data.relation)
            ? 'reaction-edge'
            : 'source-edge',
  }));

  if (state.cy) state.cy.destroy();
  state.cy = cytoscape({
    container: document.getElementById('graph'),
    elements: [...nodes, ...edges],
    style: [
      {
        selector: 'node',
        style: {
          'background-color': ele => ({
            Disease: '#e64c68',
            Protein: '#2e86de',
            Reaction: '#e58d35',
            Metabolite: '#21a179',
            Chemical: '#21a179',
            Drug: '#7a4fd0',
          }[ele.data('type')] || '#7b8fa6'),
          'label': 'data(displayLabel)',
          'color': '#17324d',
          'text-valign': 'bottom',
          'text-halign': 'center',
          'text-margin-y': 6,
          'font-size': '8px',
          'width': 34,
          'height': 34,
          'border-width': 2,
          'border-color': '#fff',
          'text-wrap': 'wrap',
          'text-max-width': '110px',
        },
      },
      { selector: 'node[type="Disease"]', style: { 'width': 52, 'height': 52, 'font-size': '10px', 'font-weight': 'bold' } },
      { selector: 'node[type="Protein"]', style: { 'shape': 'round-rectangle', 'width': 54, 'height': 34, 'font-weight': 'bold' } },
      { selector: 'node[type="Reaction"]', style: { 'shape': 'hexagon', 'width': 32, 'height': 32 } },
      { selector: 'node[type="Metabolite"]', style: { 'shape': 'diamond', 'width': 26, 'height': 26 } },
      { selector: 'node[type="Drug"], node[type="Chemical"]', style: { 'shape': 'ellipse', 'width': 26, 'height': 26 } },
      { selector: 'node.gm1-candidate', style: { 'background-color': '#f0a43b', 'border-color': '#9a6500', 'border-width': 4 } },
      { selector: 'node.ugcg-focus', style: { 'background-color': '#1769aa', 'border-color': '#0d3d64', 'border-width': 4, 'width': 64, 'height': 42 } },
      { selector: 'node.gm1-root', style: { 'border-width': 4, 'border-color': '#9e2440' } },
      {
        selector: 'edge',
        style: {
          'curve-style': 'bezier',
          'width': 1.8,
          'line-color': '#8da2b6',
          'target-arrow-color': '#8da2b6',
          'target-arrow-shape': 'triangle',
          'label': ele => graph.view === 'all'
            || ['has_input', 'has_output'].includes(ele.data('relation'))
            ? ''
            : ele.data('relation_label'),
          'font-size': '7px',
          'color': '#58718b',
          'text-background-color': '#fff',
          'text-background-opacity': .9,
          'text-background-padding': '2px',
        },
      },
      { selector: 'edge.contextual', style: { 'line-style': 'dashed', 'line-color': '#c18a97', 'target-arrow-shape': 'none', 'label': 'data(relation_label)' } },
      { selector: 'edge.activity', style: { 'line-color': '#d98616', 'target-arrow-color': '#d98616', 'width': 2.8 } },
      { selector: 'edge.inhibition', style: { 'line-color': '#b34454', 'target-arrow-color': '#b34454', 'width': 2.6 } },
      { selector: 'edge.reaction-edge', style: { 'line-color': '#6b9eb6', 'target-arrow-color': '#6b9eb6' } },
      { selector: 'node.highlight', style: { 'border-width': 5, 'border-color': '#ffb703' } },
      { selector: 'node:selected', style: { 'border-width': 4, 'border-color': '#102a43' } },
    ],
  });
  state.cy.on('tap', 'node', event => showGM1NodeDetails(event.target.id()));
  state.cy.on('tap', 'edge', event => showGM1EdgeDetails(event.target.data()));
  state.cy.layout(graph.view === 'all'
    ? { name: 'cose', animate: false, fit: true, padding: 45, nodeRepulsion: 5000, idealEdgeLength: 80 }
    : { name: 'preset', fit: true, padding: 30 }).run();
}

function renderGM1Predictions(predictions, limit) {
  const container = document.getElementById('predictionList');
  const visible = predictions.slice(0, limit);
  const notice = '<p class="gm1-data-note">Ranked model candidates are highlighted in gold. The supplied graph also records UGCG activity edges for these compounds; this is source evidence, not proof of clinical efficacy.</p>';
  container.innerHTML = `${notice}${visible.map(candidate => {
    const ic50 = candidate.experimental_IC50_nM === null
      ? 'No IC50 value'
      : `IC50 ${escapeHtml(String(candidate.experimental_IC50_nM))} nM`;
    const name = candidate.name || candidate.drug_id;
    return `
      <button class="gm1-candidate-card" type="button" data-candidate="${escapeAttr(candidate.drug_id)}">
        <span class="gm1-candidate-rank">#${escapeHtml(String(candidate.rank))} · predicted</span>
        <strong>${escapeHtml(name)}</strong>
        <span>Inhibition score: ${escapeHtml(String(candidate.inhibition_score))} · raw ${escapeHtml(String(candidate.inhibition_raw_score))}</span>
        <small>${ic50} · ${escapeHtml(String(candidate.number_of_IC50_records || 0))} IC50 record(s) · ${escapeHtml(candidate.drug_id)}</small>
      </button>`;
  }).join('')}`;
  container.querySelectorAll('.gm1-candidate-card').forEach(button => {
    button.onclick = () => focusGM1Candidate(button.dataset.candidate);
  });
}

function showGM1NodeDetails(nodeId) {
  if (!state.gm1Graph) return;
  const nodeElement = state.gm1Graph.nodes.find(item => item.data.id === nodeId);
  if (!nodeElement) return;
  const node = nodeElement.data;
  const incident = state.gm1Graph.edges.filter(edge =>
    edge.data.source === nodeId || edge.data.target === nodeId);
  const nodeById = new Map(state.gm1Graph.nodes.map(item => [item.data.id, item.data]));
  const metadataRows = Object.entries(node.metadata || {})
    .filter(([, value]) => value !== null && value !== '')
    .map(([key, value]) => `<div class="detail-row"><strong>${escapeHtml(key.replace(/_/g, ' '))}</strong><span>${escapeHtml(String(value))}</span></div>`)
    .join('');
  const modelFeatureRows = Object.entries(node.model_features || {})
    .map(([key, value]) => `<div class="detail-row"><strong>${escapeHtml(key.replace(/_/g, ' '))}</strong><span>${escapeHtml(String(value))}</span></div>`)
    .join('');
  const candidate = node.candidate_data;
  const candidateRows = candidate ? `
    <div class="detail-row"><strong>Prediction rank</strong><span>#${escapeHtml(String(candidate.rank))} of 20</span></div>
    <div class="detail-row"><strong>Inhibition score</strong><span>${escapeHtml(String(candidate.inhibition_score))}</span></div>
    <div class="detail-row"><strong>Raw model score</strong><span>${escapeHtml(String(candidate.inhibition_raw_score))}</span></div>
    <div class="detail-row"><strong>Experimental IC50</strong><span>${candidate.experimental_IC50_nM === null ? 'Not supplied' : `${escapeHtml(String(candidate.experimental_IC50_nM))} nM`}</span></div>
    <div class="detail-row"><strong>Evidence note</strong><span>${candidate.has_ugcg_activity_edge ? 'A source-graph UGCG activity edge is present.' : 'No UGCG activity edge was found in the supplied graph.'}</span></div>` : '';
  const connections = incident.map(edge => {
    const otherId = edge.data.source === nodeId ? edge.data.target : edge.data.source;
    const other = nodeById.get(otherId);
    const otherName = other ? other.label : otherId;
    const evidence = [
      edge.data.evidence_source,
      edge.data.evidence_detail,
      edge.data.standard_value !== null && edge.data.standard_value !== undefined
        ? `${edge.data.standard_value} ${edge.data.standard_units || ''}`
        : null,
    ].filter(Boolean).join(' · ');
    return `<li><strong>${escapeHtml(otherName)}</strong><span>— ${escapeHtml(edge.data.relation_meaning || edge.data.relation_label || edge.data.relation)}${edge.data.is_contextual ? ' (context only)' : ''}${evidence ? `<br>${escapeHtml(evidence)}` : ''}</span></li>`;
  }).join('');
  const note = node.is_context_node
    ? '<p class="gm1-node-note">The disease focus is not a node in the supplied CSVs. Its dashed links are study-context guides, not asserted disease-to-gene evidence.</p>'
    : candidate
      ? '<p class="gm1-node-note">This compound is a ranked UGCG candidate and also appears in the supplied activity graph.</p>'
      : '';
  document.getElementById('nodeDetails').innerHTML = `
    <h3 class="detail-name">${escapeHtml(node.label || node.node_name || node.id)}</h3>
    <span class="detail-type">${escapeHtml(node.type || 'Unknown')}</span>
    <div class="detail-grid">
      <div class="detail-row"><strong>Node ID</strong><span>${escapeHtml(node.id)}</span></div>
      ${node.node_name && node.node_name !== node.label ? `<div class="detail-row"><strong>Source name</strong><span>${escapeHtml(node.node_name)}</span></div>` : ''}
      ${metadataRows}
      ${candidateRows}
      ${node.is_ugcg ? '<div class="detail-row"><strong>Focus</strong><span>UGCG target protein</span></div>' : ''}
    </div>
    ${note}
    ${modelFeatureRows ? `<details class="gm1-model-features"><summary>Encoded model features</summary><p class="gm1-node-note">Continuous values are normalized model inputs, not raw measurements.</p><div class="detail-grid">${modelFeatureRows}</div></details>` : ''}
    <h4>Visible connections (${incident.length})</h4>
    <ul class="connected-list">${connections || '<li>No connections in this view</li>'}</ul>`;
}

function showGM1EdgeDetails(edge) {
  const metadata = Object.entries(edge)
    .filter(([key, value]) => ![
      'id', 'source', 'target', 'relation', 'relation_label', 'relation_meaning',
      'is_contextual',
    ].includes(key) && value !== null && value !== '')
    .map(([key, value]) => `<div class="detail-row"><strong>${escapeHtml(key.replace(/_/g, ' '))}</strong><span>${escapeHtml(String(value))}</span></div>`)
    .join('');
  document.getElementById('nodeDetails').innerHTML = `
    <h3 class="detail-name">${escapeHtml(edge.relation_label || edge.relation)}</h3>
    <div class="detail-grid">
      <div class="detail-row"><strong>Source</strong><span>${escapeHtml(edge.source)}</span></div>
      <div class="detail-row"><strong>Target</strong><span>${escapeHtml(edge.target)}</span></div>
      <div class="detail-row"><strong>Meaning</strong><span>${escapeHtml(edge.relation_meaning || 'Supplied graph relationship')}</span></div>
      ${edge.is_contextual ? '<div class="detail-row"><strong>Status</strong><span>Study-context guide only; not a source-graph association.</span></div>' : ''}
      ${metadata}
    </div>`;
}

async function loadGM1Graph(view, limit, focusNodeId) {
  const loadSequence = ++state.gm1LoadSequence;
  state.gm1View = view;
  state.gm1Limit = limit;
  graphStatus.textContent = 'Loading GM1 network...';
  document.getElementById('nodeDetails').innerHTML = '<p class="empty-state">Loading GM1 node information...</p>';
  try {
    const graph = await loadJson(`/api/gm1/graph?view=${encodeURIComponent(view)}&limit=${limit}`);
    if (loadSequence !== state.gm1LoadSequence || state.mode !== 'gm1') return;
    state.gm1Graph = graph;
    renderGM1Predictions(graph.predictions, limit);
    initGM1Cytoscape(graph);
    document.getElementById('statDiseases').textContent = '1';
    document.getElementById('statNodes').textContent = String(graph.source_node_count + 1);
    document.getElementById('statEdges').textContent = String(graph.source_edge_count + 6);
    document.getElementById('gm1PathwayButton').classList.toggle('active', view === 'pathway');
    document.getElementById('gm1TopFiveButton').classList.toggle('active', view === 'candidates' && limit === 5);
    document.getElementById('gm1TopTwentyButton').classList.toggle('active', view === 'candidates' && limit === 20);
    document.getElementById('gm1AllButton').classList.toggle('active', view === 'all');
    const shown = `${graph.node_count} nodes and ${graph.edge_count} links`;
    graphStatus.textContent = view === 'all'
      ? `All supplied GM1 evidence: ${shown}.`
      : view === 'pathway'
        ? `GM1 pathway overview: ${shown}.`
        : `GM1 with top ${limit} UGCG candidates: ${shown}.`;
    if (focusNodeId) focusGM1Candidate(focusNodeId);
    else showGM1NodeDetails('GM1:gangliosidosis');
  } catch (error) {
    if (loadSequence !== state.gm1LoadSequence) return;
    graphStatus.textContent = `Could not load GM1 graph: ${error.message}`;
    document.getElementById('nodeDetails').innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
    document.getElementById('predictionList').innerHTML = '<p class="empty-state">GM1 candidates could not be loaded.</p>';
  }
}

function focusGM1Candidate(nodeId) {
  if (!state.cy) return;
  if (state.gm1View !== 'candidates' || !state.cy.getElementById(nodeId).length) {
    const candidate = state.gm1Graph?.predictions.find(item => item.drug_id === nodeId);
    loadGM1Graph('candidates', candidate && candidate.rank > 5 ? 20 : 5, nodeId);
    return;
  }
  state.cy.nodes().removeClass('highlight');
  const candidateNode = state.cy.getElementById(nodeId);
  candidateNode.addClass('highlight');
  state.cy.fit(candidateNode.closedNeighborhood(), 90);
  showGM1NodeDetails(nodeId);
}

async function switchToGM1Graph() {
  state.mode = 'gm1';
  hideProductTour();
  state.diseaseLoadSequence += 1;
  state.nodeDetailsSequence += 1;
  document.getElementById('stepRevealButton').classList.add('hidden');
  document.body.classList.add('gm1-mode');
  document.getElementById('leftPanelTitle').textContent = 'GM1 focus';
  document.getElementById('diseaseCountBadge').textContent = '1';
  document.getElementById('graphEyebrow').textContent = 'GM1 study network';
  document.getElementById('selectedDiseaseName').textContent = 'GM1 gangliosidosis · UGCG';
  document.getElementById('appTitle').textContent = 'GM1 / UGCG Graph Explorer';
  document.title = 'GM1 / UGCG Graph Explorer';
  document.getElementById('nodePanelTitle').textContent = 'GM1 node information';
  document.getElementById('predictionPanelTitle').textContent = 'UGCG ranked candidates';
  document.getElementById('predictionBadge').textContent = 'Top 5 / 20';
  document.getElementById('gm1Selector').classList.remove('hidden');
  document.getElementById('gm1Legend').classList.remove('hidden');
  document.getElementById('gm1ToolbarActions').classList.remove('hidden');
  document.getElementById('rareToolbarActions').classList.add('hidden');
  document.getElementById('pathDrawer').classList.add('hidden');
  if (state.cy) {
    state.cy.destroy();
    state.cy = null;
  }
  await loadGM1Graph('candidates', 5);
}

async function switchToRareDiseaseGraph() {
  state.mode = 'hetionet';
  state.gm1LoadSequence += 1;
  document.body.classList.remove('gm1-mode');
  document.getElementById('gm1Selector').classList.add('hidden');
  document.getElementById('gm1Legend').classList.add('hidden');
  document.getElementById('gm1ToolbarActions').classList.add('hidden');
  document.getElementById('leftPanelTitle').textContent = 'Rare Diseases';
  document.getElementById('diseaseCountBadge').textContent = String(state.diseases.length || 12);
  document.getElementById('graphEyebrow').textContent = 'Current disease';
  document.getElementById('selectedDiseaseName').textContent = state.disease?.disease_name || 'Select a disease';
  document.getElementById('appTitle').textContent = 'Hetionet Rare Disease Knowledge Graph Explorer';
  document.title = 'Hetionet Rare Disease Knowledge Graph Explorer';
  document.getElementById('nodePanelTitle').textContent = 'Node information';
  document.getElementById('predictionPanelTitle').textContent = 'Predicted drug candidates';
  document.getElementById('predictionBadge').textContent = 'Tier A / Tier B';
  document.getElementById('rareToolbarActions').classList.remove('hidden');
  document.getElementById('statDiseases').textContent = document.getElementById('statDiseases').dataset.original || '12';
  document.getElementById('statNodes').textContent = document.getElementById('statNodes').dataset.original || '';
  document.getElementById('statEdges').textContent = document.getElementById('statEdges').dataset.original || '';
  if (state.disease) {
    await selectDisease(state.disease);
  } else {
    if (state.cy) {
      state.cy.destroy();
      state.cy = null;
    }
    document.getElementById('stepRevealButton').classList.add('hidden');
    if (!state.diseases.length) await renderDiseaseList();
    graphStatus.textContent = 'Choose a disease to begin';
  }
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  }[character]));
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}

const graphMenuToggle = document.getElementById('graphMenuToggle');
const graphMenu = document.getElementById('graphMenu');
document.querySelectorAll('.tour-tip').forEach(tip => {
  tip.querySelector('.tour-dismiss').onclick = () => {
    dismissedTourTips.add(tip.id);
    tip.classList.add('hidden');
  };
});
window.addEventListener('resize', positionProductTour);
window.addEventListener('scroll', positionProductTour, true);
graphMenuToggle.onclick = () => {
  const isExpanded = graphMenuToggle.getAttribute('aria-expanded') === 'true';
  graphMenu.classList.toggle('hidden', isExpanded);
  graphMenuToggle.setAttribute('aria-expanded', String(!isExpanded));
};
document.getElementById('switchRareGraph').onclick = () => {
  graphMenu.classList.add('hidden');
  graphMenuToggle.setAttribute('aria-expanded', 'false');
  switchToRareDiseaseGraph();
};
document.getElementById('switchGM1Graph').onclick = () => {
  graphMenu.classList.add('hidden');
  graphMenuToggle.setAttribute('aria-expanded', 'false');
  switchToGM1Graph();
};
document.addEventListener('click', event => {
  if (!event.target.closest('.brand-switcher')) {
    graphMenu.classList.add('hidden');
    graphMenuToggle.setAttribute('aria-expanded', 'false');
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    graphMenu.classList.add('hidden');
    graphMenuToggle.setAttribute('aria-expanded', 'false');
  }
});
document.getElementById('gm1RootButton').onclick = () => loadGM1Graph('candidates', state.gm1Limit);
document.getElementById('gm1PathwayButton').onclick = () => loadGM1Graph('pathway', state.gm1Limit);
document.getElementById('gm1TopFiveButton').onclick = () => loadGM1Graph('candidates', 5);
document.getElementById('gm1TopTwentyButton').onclick = () => loadGM1Graph('candidates', 20);
document.getElementById('gm1AllButton').onclick = () => loadGM1Graph('all', state.gm1Limit);
document.getElementById('gm1FitButton').onclick = () => state.cy && state.cy.fit(undefined, 40);

document.getElementById('fitButton').onclick = () => state.cy && state.cy.fit(undefined, 30);
document.getElementById('resetButton').onclick = () => state.disease && selectDisease(state.disease);
document.getElementById('stepRevealButton').onclick = revealNextDiseaseStage;
document.getElementById('pathButton').onclick = showPaths;
document.getElementById('closePaths').onclick = () => document.getElementById('pathDrawer').classList.add('hidden');

document.getElementById('fullGraphButton').onclick = showFullKnowledgeGraph;

async function showFullKnowledgeGraph() {
  hideProductTour();
  const graph = await loadJson('/api/full-graph');
  document.getElementById('stepRevealButton').classList.add('hidden');
  state.graph = graph;
  const elements = [];
  state.nodeLevels.clear();
  state.levelCounts.clear();
  state.levelTypeCounts.clear();
  state.expandedNodes.clear();
  state.pathMode = false;
  graph.nodes.forEach(node => elements.push(createNodeElement(node, 1)));
  graph.edges.forEach(edge => {
    const levelColor = LEVEL_COLORS[0];
    const classes = edge.data.is_prediction
      ? `prediction ${edge.data.prediction_tier === 'Tier A' ? 'prediction-tier-a' : 'prediction-tier-b'}`
      : '';
    elements.push({ data: { ...edge.data, graphLevel: 1, levelColor }, classes });
  });
  if (state.cy) state.cy.destroy();
  state.cy = cytoscape({
    container: document.getElementById('graph'),
    elements,
    style: [
      { selector: 'node', style: { 'background-color': ele => nodeStyle(ele.data('type')), 'label': 'data(displayLabel)', 'color': '#17324d', 'text-valign': 'bottom', 'text-halign': 'center', 'font-size': '9px', 'width': 34, 'height': 34, 'text-wrap': 'wrap', 'text-max-width': '120px' } },
      { selector: 'node[type="Compound"]', style: { 'shape': 'diamond' } },
      { selector: 'node.predicted-tier-a', style: { 'background-color': '#f0a43b', 'border-color': '#a76100', 'border-width': 4 } },
      { selector: 'node.predicted-tier-b', style: { 'background-color': '#2bb5a5', 'border-color': '#087c72', 'border-width': 4 } },
      { selector: 'edge', style: { 'curve-style': 'bezier', 'width': 1.5, 'line-color': ele => ele.data('levelColor'), 'target-arrow-color': ele => ele.data('levelColor'), 'target-arrow-shape': 'triangle', 'label': 'data(relation)', 'font-size': '8px' } },
      { selector: 'edge.prediction', style: { 'line-style': 'dashed', 'width': 4, 'label': 'data(prediction_tier)' } },
      { selector: 'edge.prediction-tier-a', style: { 'line-color': '#d98616', 'target-arrow-color': '#d98616' } },
      { selector: 'edge.prediction-tier-b', style: { 'line-color': '#168f83', 'target-arrow-color': '#168f83' } },
    ],
  });
  bindGraphEvents();
  const layout = graph.node_count > 1000
    ? { name: 'grid', rows: Math.ceil(Math.sqrt(graph.node_count)), animate: false, fit: true, padding: 30 }
    : { name: 'cose', animate: true, fit: true, padding: 30, nodeRepulsion: node => 7000, idealEdgeLength: edge => 65 };
  state.cy.layout(layout).run();
  document.getElementById('pathDrawer').classList.add('hidden');
  graphStatus.textContent = `Whole extracted focused graph loaded: ${graph.node_count} nodes and ${graph.edge_count} edges.`;
}

renderDiseaseList();
