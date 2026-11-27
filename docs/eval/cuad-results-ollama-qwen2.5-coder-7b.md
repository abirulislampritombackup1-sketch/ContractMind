# CUAD accuracy test — Ollama qwen2.5-coder:7b (local)

40 CUAD v1 contracts (seed 7), compared with the expert labels. Run 2026-11-26. The model read the first 40,000 characters of each contract.

Local run: context 20480 tokens, 73.3 output tokens/s, 3150 prompt tokens/s, 8.5 s per contract.

| | Precision | Recall | F1 |
| --- | --- | --- | --- |
| **All 12 clause types (micro)** | 78% | 68.3% | 72.8% |

- Governing law matches the label: **80.6%**
- Evidence quotes found verbatim in the contract: **70.7%**
- Tokens used: 249,837

| Clause type (CUAD) | Contracts with it | Precision | Recall | F1 |
| --- | --- | --- | --- | --- |
| Cap On Liability | 22 | 67.7% | 95.5% | 79.2% |
| Uncapped Liability | 10 | –% | 0% | –% |
| Termination For Convenience | 11 | 50% | 90.9% | 64.5% |
| Non-Compete | 11 | 75% | 27.3% | 40% |
| Exclusivity | 15 | 80% | 80% | 80% |
| Change Of Control | 11 | 70% | 63.6% | 66.7% |
| Anti-Assignment | 30 | 100% | 76.7% | 86.8% |
| Audit Rights | 15 | 100% | 73.3% | 84.6% |
| Ip Ownership Assignment | 16 | 78.9% | 93.8% | 85.7% |
| Insurance | 17 | 100% | 47.1% | 64% |
| Source Code Escrow | 1 | –% | 0% | –% |
| Most Favored Nation | 2 | –% | 0% | –% |

Precision: of the clauses reported, how many CUAD's lawyers also labelled. Recall: of the labelled clauses, how many were found. "–" means there were no positive cases to measure.
