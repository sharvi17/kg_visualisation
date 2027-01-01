# Hetionet Rare Disease Knowledge Graph Explorer

A local Flask and Cytoscape.js application for exploring 12 project rare diseases, their connected Hetionet context, and model-predicted drug candidates.

## Input data

- `data/final_nodes.csv`: `id`, `name`, and `kind`.
- `data/final_edges_with_properties.csv`: source, relation, target, source/target indices, and relationship properties such as `sign`, `weight`, `action`, `affinity_nM`, `ancestor`, `depth`, and `rel_gnn`.
- `data/top_5_tier_A_and_B_drugs.csv`: disease, tier, compound ID/name, GNN score/percentile, evidence total, and combined score.

The extractor validates prediction compounds against the node file. Predictions remain distinct from established source-graph relationships. The initial disease view shows Tier A candidates connected to associated genes only where supplied compound-to-gene edges support that route; Tier B GNN candidates have dashed prediction links to the disease. Actual `CtD`/`CpD` edges are retained to report a candidate's prior disease-treatment or palliation associations.

## GM1 / UGCG graph

The separate GM1 graph loads `..\GM1\data\nodes.csv`, `edges.csv`, `node_features.csv`, and `top_20_UGCG_candidates.csv`. Click the **HG** button in the upper-left corner and choose **GM1 / UGCG graph** to switch views. The GM1 toolbar offers a pathway overview, the top 5 or top 20 ranked candidates, and all supplied source evidence. Candidate nodes are highlighted in gold; selecting a node or edge opens its metadata and relationship evidence in the right panel.

The candidate panel shows model ranking and scores alongside the supplied experimental IC50 records. Those are different kinds of evidence and neither establishes clinical efficacy. Encoded node features can be expanded from the node-information panel; continuous feature values are normalized model inputs.

The GM1 CSVs contain six proteins (including UGCG), pathway reactions, metabolites, and compound interactions, but no GM1 disease-to-protein or symptom edges. The GM1 root and its dashed links to proteins are therefore explicitly marked as study-context guides, not source-graph associations. Only DUVOGLUSTAT has a human-readable name in the candidate file; other candidates are shown by ChEMBL ID.

## Extraction and run

From `d:\KG_visualization\Hetionet`:

```powershell
python extract_graph.py
python app.py
```

Open `http://127.0.0.1:5000` in a browser. The extractor writes focused nodes and edges, disease summaries, existing disease-gene-compound paths, and normalized predictions to `data/extracted`.

Selecting a disease initially shows only the disease node. Click the arrow beside the disease title to reveal symptoms, genes, Tier A candidates with supplied links to those genes, then Tier B dashed GNN predictions, one stage at a time. Click any revealed node to explore its other available connected relationships, arranged in type-based rows and progressive columns. Newly revealed nodes keep their positions so they can be dragged without triggering a full relayout. Node labels include a per-level index (`N1 L1`, `N1 L2`, etc.); edge colors indicate the displayed expansion level.

### Node summaries with the Groq API

The node-information panel requests a short, disease-contextual explanation from Groq's hosted `openai/gpt-oss-20b` open-weight model. Groq offers a $0 Free plan with limits; its model pricing page also lists per-token Developer-plan prices, so check your account's plan and usage before upgrading. The selected node name, type, disease context, and a small set of graph relationships are sent to Groq.

1. Create an API key at [console.groq.com/keys](https://console.groq.com/keys).
2. Open `d:\KG_visualization\Hetionet\.env` and paste the key after `GROQ_API_KEY=`:

   ```dotenv
   GROQ_API_KEY=paste_your_groq_api_key_here
   GROQ_MODEL=openai/gpt-oss-20b
   ```

3. Save `.env`, stop Flask if running, then start it again from `d:\KG_visualization\Hetionet` with `python app.py`. Refresh the browser.

The `.env` file is excluded by `.gitignore`; never commit it or share the key in chat. The application loads it automatically. If Groq rejects the request, the panel shows the provider's error response (with the key redacted) to help diagnose the problem.

The app identifies its API requests with a descriptive `User-Agent`. If an error reports Cloudflare error 1010, the request may be blocked by an access/browser-signature rule; this does not by itself mean the API key is invalid. Restart the app and retry. If it persists, try a permitted alternate network or contact Groq support.

Use **Trace focused path** on a predicted candidate (or click its predicted node) to replace the crowded graph with all source-graph prior disease-treatment/palliation associations for that compound. Where available, the graph shows a representative gene-mediated route and the supplied symptoms for each prior disease; the right-panel details list additional gene routes. Missing relationships are not invented. **Show Available Paths** also isolates a selected disease-gene-compound path. The right panel reports the routes and edge metadata; when an edge is visually reversed to read along a path, its stored source direction is shown.

## Existing source-data limits

- Node rows provide only ID, name, and category; descriptions and biological functions are not supplied.
- Some prediction tiers have fewer than five candidates, and some diseases have no Tier A rows. The app displays only the predictions present in the CSV.
- A prior disease association is reported only when an actual compound-to-disease `CtD` or `CpD` edge exists in the supplied graph.
- The GM1-specific input does not provide disease-to-protein or symptom relationships, and most candidate compound names are missing; the GM1 view does not infer those facts.
