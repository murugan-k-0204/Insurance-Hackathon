# ClauseCraft Brand Guidelines

**Version 1.0** — Identity system for **ClauseCraft**, an Agentic Insurance Product Configurator.

---

## 1. Brand Essence & Positioning

**ClauseCraft** transforms how insurers, MGAs, and insurtechs design, price, validate, and launch insurance products. By combining modular policy architecture with autonomous AI agents, ClauseCraft turns complex coverages, endorsements, exclusions, and rating rules into compliant, production-ready products in hours rather than quarters.

### Core Brand Pillars
1. **Architectural Precision** — Every coverage, rider, and exclusion fits together like engineered geometry; zero ambiguity or hidden conflicts.
2. **Institutional Trust** — Built for actuaries, underwriters, product managers, and compliance teams who demand auditability and rigor.
3. **Agentic Velocity** — Autonomous AI agents draft, cross-check, simulate, and validate policy blueprints while keeping humans firmly in command.

### Taglines & Messaging
| Context | Copy |
|---|---|
| **Category Descriptor** | Agentic Insurance Product Configurator |
| **Primary Tagline** | *Precision policy architecture, powered by AI agents.* |
| **Hero Headline** | *Craft compliant insurance products in hours, not quarters.* |
| **Short Punchline** | *From clause to coverage, autonomously.* |
| **One-Line Elevator Pitch** | ClauseCraft is an agentic insurance product configurator that lets product, actuarial, and underwriting teams assemble, validate, and launch modular policy blueprints at AI speed. |

---

## 2. Logo System

### Symbol Story: The Interlocking Clause Mark
The ClauseCraft emblem unites three deliberate ideas in a single geometric hexagon:
- **Two Interlocking `C` Ribbons** — Representing **Clause** (structural policy language) and **Craft** (modular product assembly), interlocked into a protective hexagonal shield silhouette.
- **Central Emerald 4-Point Spark** — Representing the **AI agent** at the core: autonomously validating dependencies, reconciling exclusions, and lighting up the finished coverage.

### Logo Variants (`svg/` & `images/`)
| Asset | File | Use Case |
|---|---|---|
| **Primary Horizontal (Light)** | `svg/clausecraft-logo-light.svg` | Light web headers, docs, slide covers, PDFs |
| **Primary Horizontal (Dark)** | `svg/clausecraft-logo-dark.svg` | Dark app chrome, pitch decks, developer portals |
| **Stacked Vertical** | `svg/clausecraft-stacked-light.svg` | Square avatars, print covers, event badges |
| **Full-Color Icon (Light / Dark)** | `svg/clausecraft-icon.svg`, `svg/clausecraft-icon-dark.svg` | App navigation rail, compact badges |
| **Monochrome Icons** | `svg/clausecraft-icon-mono-dark.svg`, `svg/clausecraft-icon-mono-light.svg` | Legal filings, watermarks, single-ink print |
| **Favicon** | `svg/favicon.svg` | Browser tabs, bookmarks, PWA manifest |
| **Presentation & Social PNGs** | `images/` | Pitch decks, LinkedIn, OpenGraph (`og:image`), app stores |

### Clear Space & Minimum Size
- **Clear space:** Maintain a minimum margin equal to **0.5x the height of the emblem** on all four sides.
- **Minimum size:** Digital horizontal lockup `>= 140px` wide; standalone icon `>= 16px` (`favicon.svg` recommended below `24px`).
- **Wordmark styling:** Always write **ClauseCraft** in PascalCase as one word (`ClauseCraft`, never `Clause Craft`, `clausecraft`, or `CLAUSECRAFT` in body prose).

### Misuse (Avoid)
- Do not rotate, skew, or stretch the hexagonal emblem.
- Do not recolor the emerald center spark to red or amber (reserved for compliance status).
- Do not place the light-mode dark-ink logo on dark surfaces without switching to `clausecraft-logo-dark.svg`.

---

## 3. Color Palette

ClauseCraft pairs serious institutional depth (**Obsidian Ink**) with sharp modern software clarity (**Clause Cobalt**) and an unmistakable agentic verification signal (**Craft Emerald**).

| Swatch | Name | Hex | Role |
|---|---|---|---|
| Obsidian | **Obsidian Ink** | `#0C1421` | Primary wordmark, headlines, dark-mode canvas |
| Dark Slate | **Slate Surface** | `#162235` | Dark UI cards, elevated configurator panels |
| Cobalt | **Clause Cobalt** | `#2952FF` | Primary CTAs, interactive focus, emblem ribbon |
| Emerald | **Craft Emerald** | `#00B884` | Agentic AI actions, compliance verified, center spark |
| Alabaster | **Parchment Alabaster** | `#F7F8FA` | Light-mode canvas (subtle nod to policy paper) |
| White | **Pure White** | `#FFFFFF` | Light cards, modals, primary dark-mode text |
| Slate | **Actuarial Slate** | `#526075` | Body copy, subtitles, form metadata |
| Hairline | **Blueprint Hairline** | `#DDE3EC` | Dividers, grid lines, table borders |
| Amber | **Review Amber** | `#D97706` | Underwriting warning / exclusion review state |
| Crimson | **Conflict Crimson** | `#DC2626` | Regulatory or clause-dependency conflict |

### Recommended Surface Ratio
- **70%** Neutral canvas (`#F7F8FA` light or `#0C1421` dark)
- **20%** Structural surfaces & typography (`#FFFFFF` / `#162235` / `#526075`)
- **8%** Clause Cobalt (`#2952FF`) for primary actions and active nodes
- **2%** Craft Emerald (`#00B884`) reserved strictly for AI agent sparks and verified compliance checks

---

## 4. Typography

| Role | Font Family | Weights | Tracking | Usage |
|---|---|---|---|---|
| **Display & Wordmark** | `Plus Jakarta Sans` | `600`, `700`, `800` | `-0.03em` | Logo wordmark, hero titles, section headers |
| **UI & Body** | `Inter` | `400`, `500`, `600` | `0em` | Product UI, paragraphs, labels, tables |
| **Technical / Policy Spec** | `JetBrains Mono` | `400`, `500` | `0em` | Clause IDs (`CL-CYB-104`), ISO codes, rating formulas, JSON |

> **Subtitle / Eyebrow style:** `Inter SemiBold`, uppercase, `0.14em`–`0.18em` letter-spacing, Actuarial Slate (`#526075` light / `#94A3B8` dark).

---

## 5. Voice & Tone

- **Clear & Authoritative, Never Stuffy:** Speak fluent insurance (perils, endorsements, limits, deductibles, filings) without burying users in legalese.
- **Show Proof, Not Hype:** Prefer concrete outcomes (*"Validates 48 state filing rules in 12 seconds"*) over vague AI buzzwords (*"Revolutionary magical AI"*).
- **Human-in-Command:** Frame AI agents as tireless co-architects (*"Drafted by Underwriting Agent — ready for actuarial sign-off"*).

---

## 6. Visual & UI Motifs

- **Architectural Blueprint Grids:** Ultra-subtle `1px` grid lines (`opacity: 0.06` on dark, `#DDE3EC` at `0.4` on light) evoke engineered precision.
- **Modular Glass Clause Plates:** Represent coverages, riders, and rating tables as crisp modular cards connected by cobalt/emerald dependency lines.
- **Agentic Verification Pulse:** Use Craft Emerald (`#00B884`) badges with a tiny 4-point spark glyph to distinguish agent-verified clauses from manual drafts.
