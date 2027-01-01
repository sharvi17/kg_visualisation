import argparse
from pathlib import Path

import pandas as pd

TARGET_DISEASES = [
    ("GM1 Gangliosidosis", "Disease::PROJECT::GM1_Gangliosidosis", ["GLB1"]),
    ("Tay-Sachs", "Disease::PROJECT::Tay_Sachs", ["HEXA"]),
    ("Sandhoff", "Disease::PROJECT::Sandhoff", ["HEXB"]),
    ("Gaucher", "Disease::PROJECT::Gaucher", ["GBA1"]),
    ("Fabry", "Disease::PROJECT::Fabry", ["GLA"]),
    ("Pompe", "Disease::PROJECT::Pompe", ["GAA"]),
    ("Sanfilippo", "Disease::PROJECT::Sanfilippo", ["SGSH", "NAGLU", "HGSNAT", "GNS"]),
    ("MPS I", "Disease::PROJECT::MPS_I", ["IDUA"]),
    ("Niemann-Pick A/B", "Disease::PROJECT::Niemann_Pick_A_B", ["SMPD1"]),
    ("Krabbe", "Disease::PROJECT::Krabbe", ["GALC"]),
    ("Metachromatic Leukodystrophy (MLD)", "Disease::PROJECT::MLD", ["ARSA"]),
    ("Cystinosis", "Disease::PROJECT::Cystinosis", ["CTNS"]),
]

GENE_COMPOUND_RELATIONS = {"CbG", "CdG", "CuG"}
DISEASE_GENE_RELATIONS = {"DaG", "DdG", "DuG"}

RELATIONSHIP_VOCABULARY = {
    "AdG": "Anatomy downregulates Gene",
    "AeG": "Anatomy expresses Gene",
    "AuG": "Anatomy upregulates Gene",
    "CbG": "Compound binds Gene",
    "CcSE": "Compound causes Side Effect",
    "CdG": "Compound downregulates Gene",
    "CpD": "Compound palliates Disease",
    "CrC": "Compound resembles Compound",
    "CtD": "Compound treats Disease",
    "CuG": "Compound upregulates Gene",
    "DaG": "Disease associates with Gene",
    "DdG": "Disease downregulates Gene",
    "DlA": "Disease localizes to Anatomy",
    "DpS": "Disease presents Symptom",
    "DpS_manual": "Curated disease presents Symptom",
    "DrD": "Disease resembles Disease",
    "DuG": "Disease upregulates Gene",
    "GcG": "Gene covaries with Gene",
    "GiG": "Gene interacts with Gene",
    "GpBP": "Gene participates in Biological Process",
    "GpCC": "Gene participates in Cellular Component",
    "GpMF": "Gene participates in Molecular Function",
    "GpPW": "Gene participates in Pathway",
    "Gr>G": "Gene regulates Gene",
    "PCiC": "Pharmacologic Class includes Compound",
    "ChEMBL_Chaperone": "Dataset-specific ChEMBL chaperone relationship",
}

PREDICTION_COLUMNS = {
    "disease",
    "selected_from_tier",
    "compound_id",
    "compound",
    "gnn_score",
    "gnn_pct",
    "ev_total",
    "combined",
}


def relation_meaning(code):
    return RELATIONSHIP_VOCABULARY.get(code, "Unlisted relationship in source dataset")


def load_predictions(path, nodes):
    predictions = pd.read_csv(path)
    missing_columns = PREDICTION_COLUMNS - set(predictions.columns)
    if missing_columns:
        raise ValueError(f"Missing prediction columns: {sorted(missing_columns)}")

    disease_ids = {name: disease_id for name, disease_id, _ in TARGET_DISEASES}
    disease_ids["MLD"] = "Disease::PROJECT::MLD"
    unknown_diseases = sorted(set(predictions["disease"]) - set(disease_ids))
    if unknown_diseases:
        raise ValueError(f"Predictions refer to unknown diseases: {unknown_diseases}")

    missing_compounds = sorted(set(predictions["compound_id"]) - set(nodes["id"]))
    if missing_compounds:
        raise ValueError(f"Predicted compounds are missing from the node CSV: {missing_compounds}")

    predictions = predictions.copy()
    predictions["disease_id"] = predictions["disease"].map(disease_ids)
    predictions["disease_name"] = predictions["disease"]
    predictions["drug_id"] = predictions["compound_id"]
    predictions["drug_name"] = predictions["compound"]
    predictions["tier_label"] = predictions["selected_from_tier"].map({
        "A_direct": "Tier A",
        "B_gnn_suggested": "Tier B",
    })
    unknown_tiers = sorted(predictions.loc[predictions["tier_label"].isna(), "selected_from_tier"].unique())
    if unknown_tiers:
        raise ValueError(f"Unknown prediction tiers: {unknown_tiers}")
    predictions["rank"] = predictions.groupby(["disease_id", "selected_from_tier"]).cumcount() + 1
    predictions["is_prediction"] = True
    return predictions


def main():
    parser = argparse.ArgumentParser(description="Extract the rare-disease and prediction-focused graph")
    parser.add_argument("--nodes", default="data/final_nodes.csv")
    parser.add_argument("--edges", default="data/final_edges_with_properties.csv")
    parser.add_argument("--predictions", default="data/top_5_tier_A_and_B_drugs.csv")
    parser.add_argument("--output", default="data/extracted")
    parser.add_argument("--max-path-length", type=int, default=4)
    args = parser.parse_args()

    base = Path(__file__).resolve().parent
    nodes_path = (base / args.nodes).resolve() if not Path(args.nodes).is_absolute() else Path(args.nodes)
    edges_path = (base / args.edges).resolve() if not Path(args.edges).is_absolute() else Path(args.edges)
    predictions_path = (base / args.predictions).resolve() if not Path(args.predictions).is_absolute() else Path(args.predictions)
    out_dir = (base / args.output).resolve() if not Path(args.output).is_absolute() else Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    nodes = pd.read_csv(nodes_path)
    edges = pd.read_csv(edges_path, low_memory=False)

    required_node_cols = {"id", "name", "kind"}
    required_edge_cols = {"source", "relation", "target"}
    missing_node_cols = required_node_cols - set(nodes.columns)
    missing_edge_cols = required_edge_cols - set(edges.columns)
    if missing_node_cols:
        raise ValueError(f"Missing node columns: {sorted(missing_node_cols)}")
    if missing_edge_cols:
        raise ValueError(f"Missing edge columns: {sorted(missing_edge_cols)}")

    for column in ("source_idx", "target_idx"):
        if column not in edges.columns:
            edges[column] = None

    predictions = load_predictions(predictions_path, nodes)
    disease_ids = {disease_id for _, disease_id, _ in TARGET_DISEASES}
    gene_rows = nodes[(nodes["kind"] == "Gene") & nodes["name"].notna()].copy()
    node_by_id = nodes.set_index("id").to_dict("index")
    gene_by_name = {
        row["name"].upper(): row["id"]
        for _, row in gene_rows.iterrows()
    }

    disease_edges = edges[
        edges["source"].isin(disease_ids) | edges["target"].isin(disease_ids)
    ]
    disease_neighbor_ids = set(disease_edges["source"]) | set(disease_edges["target"])
    predicted_compound_ids = set(predictions["drug_id"])

    # Keep one-hop context around disease links and predicted compounds. This includes
    # symptoms, gene-gene edges, and each candidate's known disease/compound links.
    context_seed_ids = disease_ids | disease_neighbor_ids | predicted_compound_ids
    focused_edges = edges[
        edges["source"].isin(context_seed_ids) | edges["target"].isin(context_seed_ids)
    ].copy()
    predicted_gene_ids = set(
        edges.loc[
            edges["source"].isin(predicted_compound_ids)
            & edges["relation"].isin(GENE_COMPOUND_RELATIONS),
            "target",
        ]
    )
    disease_node_ids = set(nodes.loc[nodes["kind"] == "Disease", "id"])
    linked_disease_gene_edges = edges[
        edges["source"].isin(disease_node_ids)
        & edges["relation"].isin(DISEASE_GENE_RELATIONS)
        & edges["target"].isin(predicted_gene_ids)
    ]
    focused_edges = pd.concat(
        [focused_edges, linked_disease_gene_edges],
        ignore_index=True,
    )
    focused_edges = focused_edges.drop_duplicates(subset=["source", "relation", "target"])
    focused_edges["relation_abbreviation"] = focused_edges["relation"]
    focused_edges["relation_meaning"] = focused_edges["relation"].map(relation_meaning)

    focused_node_ids = (
        context_seed_ids
        | set(focused_edges["source"])
        | set(focused_edges["target"])
    )
    focused_nodes = nodes[nodes["id"].isin(focused_node_ids)].copy()

    summary_rows = []
    path_rows = []
    for display_name, disease_id, intended_genes in TARGET_DISEASES:
        disease_row = node_by_id.get(disease_id)
        disease_exists = disease_row is not None
        disease_gene_edges = edges[
            (edges["source"] == disease_id)
            & (edges["relation"] == "DaG")
        ]
        found_gene_ids = set(disease_gene_edges["target"])
        associated_symptom_ids = set(
            edges.loc[
                (edges["source"] == disease_id) & edges["relation"].isin({"DpS", "DpS_manual"}),
                "target",
            ]
        )
        missing_genes = [
            gene for gene in intended_genes
            if gene.upper() not in gene_by_name
        ]

        compound_gene_edges = edges[
            edges["relation"].isin(GENE_COMPOUND_RELATIONS)
            & edges["target"].isin(found_gene_ids)
        ]
        compound_ids = set(compound_gene_edges["source"])
        valid_compound_paths = []
        for gene_id in sorted(found_gene_ids):
            gene_compounds = compound_gene_edges[compound_gene_edges["target"] == gene_id]
            gene_row = node_by_id.get(gene_id, {})
            for compound_id, compound_rows in gene_compounds.groupby("source"):
                compound_row = node_by_id.get(compound_id, {})
                relations = sorted(compound_rows["relation"].dropna().unique())
                meaning = " | ".join(relation_meaning(code) for code in relations)
                relation = " | ".join(relations)
                valid_compound_paths.append({
                    "disease_id": disease_id,
                    "disease_name": display_name,
                    "original_disease_name": disease_row.get("name") if disease_row else None,
                    "gene_id": gene_id,
                    "gene_name": gene_row.get("name"),
                    "compound_id": compound_id,
                    "compound_name": compound_row.get("name"),
                    "relationship": relation,
                    "relationship_meaning": meaning,
                    "path_nodes": f"{disease_id} > {gene_id} > {compound_id}",
                    "path_edges": f"DaG > {relation}",
                    "path_relationships": f"DaG > {relation}",
                    "path_relationship_meanings": f"Disease associates with Gene > {meaning}",
                    "path_direction_note": "Disease-to-gene is directed; compound-to-gene is stored in reverse by this Hetionet file.",
                    "max_path_length": args.max_path_length,
                })

        prediction_rows = predictions[predictions["disease_id"] == disease_id]
        missing_connections = []
        if not disease_exists:
            missing_connections.append("disease node missing")
        for gene in missing_genes:
            missing_connections.append(f"gene {gene} missing")
        if not found_gene_ids and intended_genes:
            missing_connections.append("no associated disease-gene relationship found")

        summary_rows.append({
            "disease_name": display_name,
            "disease_id": disease_id if disease_exists else None,
            "original_disease_name": disease_row.get("name") if disease_row else None,
            "disease_exists": disease_exists,
            "intended_genes": " | ".join(intended_genes),
            "associated_genes_found": len(found_gene_ids),
            "found_gene_ids": " | ".join(sorted(found_gene_ids)),
            "associated_symptoms_found": len(associated_symptom_ids),
            "missing_genes": " | ".join(missing_genes),
            "missing_connections": " | ".join(missing_connections),
            "relevant_compounds_found": len(compound_ids),
            "relevant_drugs_found": len(compound_ids),
            "predicted_drugs_found": len(prediction_rows),
            "valid_disease_to_compound_paths": len(valid_compound_paths),
            "valid_disease_to_drug_paths": len(valid_compound_paths),
        })
        path_rows.extend(valid_compound_paths)

    pd.DataFrame(focused_nodes).to_csv(out_dir / "focused_nodes.csv", index=False)
    focused_edges.to_csv(out_dir / "focused_edges.csv", index=False)
    pd.DataFrame(summary_rows).to_csv(out_dir / "disease_summary.csv", index=False)
    pd.DataFrame(path_rows).to_csv(out_dir / "valid_paths.csv", index=False)
    predictions.to_csv(out_dir / "predictions.csv", index=False)

    print(f"Extracted {len(focused_nodes)} nodes and {len(focused_edges)} edges.")
    print(pd.DataFrame(summary_rows)[[
        "disease_name",
        "disease_exists",
        "associated_genes_found",
        "associated_symptoms_found",
        "predicted_drugs_found",
        "relevant_compounds_found",
    ]].to_string(index=False))


if __name__ == "__main__":
    main()




r"""
cd D:\KG_visualization\Hetionet
.\.venv\Scripts\Activate.ps1
python app.py
"""


r"""
if csv updated : 
python extract_graph.py
python app.py
"""