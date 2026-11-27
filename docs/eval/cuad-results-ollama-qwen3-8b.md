# CUAD accuracy test — Ollama qwen3:8b (local)

40 CUAD v1 contracts (seed 7), compared with the expert labels. Run 2026-11-27. The model read the first 40,000 characters of each contract.

Local run: context 20480 tokens, 21.9 output tokens/s, 1587 prompt tokens/s, 23.8 s per contract.

| | Precision | Recall | F1 |
| --- | --- | --- | --- |
| **All 12 clause types (micro)** | 74.3% | 84.5% | 79.1% |

- Governing law matches the label: **88.9%**
- Evidence quotes found verbatim in the contract: **70.5%**
- Tokens used: 247,291

| Clause type (CUAD) | Contracts with it | Precision | Recall | F1 |
| --- | --- | --- | --- | --- |
| Cap On Liability | 22 | 73.3% | 100% | 84.6% |
| Uncapped Liability | 10 | 50% | 10% | 16.7% |
| Termination For Convenience | 11 | 32.3% | 90.9% | 47.6% |
| Non-Compete | 11 | 70% | 63.6% | 66.7% |
| Exclusivity | 15 | 66.7% | 93.3% | 77.8% |
| Change Of Control | 11 | 66.7% | 90.9% | 76.9% |
| Anti-Assignment | 30 | 100% | 100% | 100% |
| Audit Rights | 15 | 93.8% | 100% | 96.8% |
| Ip Ownership Assignment | 16 | 100% | 62.5% | 76.9% |
| Insurance | 17 | 94.1% | 94.1% | 94.1% |
| Source Code Escrow | 1 | 100% | 100% | 100% |
| Most Favored Nation | 2 | –% | 0% | –% |

Precision: of the clauses reported, how many CUAD's lawyers also labelled. Recall: of the labelled clauses, how many were found. "–" means there were no positive cases to measure.
