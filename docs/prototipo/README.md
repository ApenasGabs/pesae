# Pesaê — Protótipo Oficial (Clinical Precision & Vidro)

> **Projeto no FigCraft Hub (`Kraken Studio`):** `pesae` (`dcf82294-55e9-48da-a2f0-f395e7885415`)  
> **FigCraft Hub:** [`Pesaê — Protótipo Oficial`](https://design.apenasgabs.dev/files/5425c075-34ee-4130-81f6-352fefaf325c)  
> **Arquivo FigCraft:** [`pesae-prototipo-oficial.figcraft`](./pesae-prototipo-oficial.figcraft)  
> **Estrutura:** **9 páginas (`00` a `08`)** · **187 frames** · **9.971 nós** · **45 variables (Light / Dark / Vidro)** · **1 effect style (`glass`)** · **3 component sets (`BottomNav`, `BottomBar`, `BackButton`)**

---

## 1. Direção Visual & Referências de Mercado

Baseado no arquivo oficial tokens-first revisado pelo Board (Light, Dark e variantes Translúcidas/Vidro):
- **Dribbble:** Whoop, Oura e Bevel (alta legibilidade clínica, tipografia tabular gigante, barras de faixa ideal e superfícies translúcidas sutis).
- **Mobbin:** Fluxos reais de saúde/peso (Withings Health Mate, Oura, Whoop) para bottom-sheets `360×680`, telas `412×915`, estados vazios/erro/loading e navegação inferior em 4 abas.
- **Awwwards:** MyHealthPrac & Bevel Health (hierarquia editorial progressiva macro ➔ médio ➔ micro em dados biométricos).

---

## 2. Design Tokens — Light & Dark (`Guia — cores, tipografia e regras`)

| Token | Light | Dark | Uso |
| :--- | :--- | :--- | :--- |
| `bg-app` | `#F8F9FA` | `#0F172A` | Fundo principal do app |
| `surface` | `#FFFFFF` | `#112247` | Cards, bottom-sheets, barra inferior e inputs |
| `border` | `#E2E8F0` | `#354156` | Divisores e contornos de cards/inputs |
| `text-primary` | `#0F172A` (`15.7:1`) | `#F8F9FA` (`16.1:1`) | Títulos, peso hero e valores |
| `text-secondary` | `#3A465A` (`8.0:1`) | `#E2E8F0` (`10.6:1`) | Texto de apoio e rótulos legíveis |
| `text-muted` | `#64748B` (`5.6:1`) | `#8E9BAE` (`7.3:1`) | Legendas e metadados (`>= 12px`) |
| `brand` | `#1D63ED` (`5.5:1` sobre surface) | `#1D63ED` (`9.0:1` sobre surface) | CTA primário, links, item ativo da navegação e gráfico |
| `brand-tint` | `#EBF2FE` | `#122855` | Fundo de ícones, barras de progresso e botão secundário |
| `on-brand` | `#FFFFFF` (`5.5:1` sobre brand) | `#FFFFFF` (`9.2:1` sobre brand) | Texto/ícone sobre `brand` |
| `success` | `#15803D` (`5.0:1`) | `#4ADE80` (`9.6:1`) | Status `Saudável`/`Normal` e variação positiva |
| `warning` | `#B45309` (`5.0:1`) | `#FBBF24` (`10.0:1`) | Status `Acima do ideal` e avisos |
| `warning-tint` | `#FEF3C7` | — | Fundo de aviso/alerta |
| `range-low` | `#93C5FD` | `#1E3A5F` | Faixa IMC: Baixo |
| `range-healthy` | `#DCFCE7` | `#124C34` | Faixa IMC: Saudável |
| `range-over` | `#FEF3C7` | `#59321B` | Faixa IMC: Sobrepeso |
| `range-obese` | `#F4A3A3` | `#5E2424` | Faixa IMC: Obesidade |
| `scrim` | `#0F172A` (`50%`) | `#0F172A` (`50%`) | Fundo escurecido atrás de folhas |

---

## 3. Escala Tipográfica & Ergonomia

- **Famílias:** `Big Shoulders` (display de peso e unidade) + `Schibsted Grotesk` (títulos, corpo e legendas).
- **Hierarquia oficial (definida na página `00`):**
  1. **Peso grande:** `Big Shoulders 800 / 107 px` (uso exclusivo do valor principal na Home)
  2. **Display unidade:** `Big Shoulders 700 / 36 px`
  3. **Título de tela:** `Schibsted Grotesk 700 / 24 px`
  4. **Título de card:** `Schibsted Grotesk 700 / 20 px`
  5. **Corpo forte:** `Schibsted Grotesk 600 / 16 px`
  6. **Corpo:** `Schibsted Grotesk 500 / 14 px`
  7. **Legenda:** `Schibsted Grotesk 500 / 12 px` (mínimo permitido)
- **Ergonomia & Vidro:**
  - Grade de `4 px` (margem lateral `16 px`, espaço entre seções `24 px`).
  - Alvo de toque mínimo `44×44 px` com `>= 8 px` de espaçamento.
  - Raios: `8 px` em linhas/inputs, `12 px` em cards/botões, `24 px` no topo de folhas, círculo em avatares.
  - Cobertura de telas mobile (`412×915`, `375×812`), bottom-sheets `360×680` e modal desktop 2 colunas `1440×900` em variantes Light, Dark e Vidro (`glass`).

---

## 4. Páginas do Protótipo Oficial & Auditoria (`design.audit`)

Execução via MCP `figcraft` (`design.audit` com `preset: recommended`, `scope: document`, mantendo integralmente todas as edições visuais e tokens do Board):

| Página FigCraft | Escopo | Preview |
| :--- | :--- | :--- |
| `00 — Guia de cores e tipografia (para IA)` | Tokens Light/Dark, tipografia, espaçamento e diretrizes | [pagina-00.png](./telas/pagina-00.png) |
| `01 — v2 · Home mobile (412×915)` | Home claro/escuro/vidro, sem balança, folha de ações e resumo de mudanças | [pagina-01.png](./telas/pagina-01.png) |
| `02 — v2 · Demais telas (412×915)` | Histórico, Relatório, Perfil, Balança, Pesagem, Manual, Pets (+ `Gráfico e histórico ›`), Detalhe do pet (Thor + Vazio), Tara, CSV e Sheets (normal + vidro) | [pagina-02.png](./telas/pagina-02.png) |
| `03 — v2 · Abas Principais (SCR-01..12)` | Telas `SCR-01`..`SCR-12` (`360×680` Light, Dark e Vidro) | [pagina-03.png](./telas/pagina-03.png) |
| `04 — v2 · Modais & Sheets (MOD-01..09b, SH-01)` | Modais `MOD-01`..`MOD-09b` (inclui Detalhe & Gráfico do Pet, Estado Vazio e Filtro Data) + `SH-01` (`360×680` Light, Dark e Vidro) | [pagina-04.png](./telas/pagina-04.png) |
| `05 — v2 · Fluxos & Banners (FLW-01..06, BNR-01..03)` | Fluxos `FLW-01`..`FLW-06` + banners `BNR-01`..`BNR-03` (`360×680` Light, Dark e Vidro) | [pagina-05.png](./telas/pagina-05.png) |
| `06 — Componentes` | Component sets reutilizáveis (`BottomNav`, `BottomBar`, `BackButton`) | [pagina-06.png](./telas/pagina-06.png) |
| `07 — Notas — Antes (referência)` | Notas de referência V1 (`Antes`) e decisões de reconstrução | [pagina-07.png](./telas/pagina-07.png) |
| `08 — v2 · Detalhe do Pet Responsivo (375×812 & 1440×900)` | Detalhe & Gráfico do Pet responsivo em mobile padrão (`375×812`) e modal desktop 2 colunas (`1440×900`) — Light & Dark ([`#111`](https://github.com/ApenasGabs/pesae/issues/111)) | [pagina-08.png](./telas/pagina-08.png) |

> **Nota da auditoria `design.audit` (`recommended`):** os **15 novos frames** do fluxo **Detalhe & Gráfico do Pet** (`MOD-09`, `MOD-09b`, `Detalhe do pet` `412×915` e Página `08` `375×812` / `1440×900`) obtiveram **0 achados `high` e 0 `medium`** (`1.441` nós verificados; `tokens` Light/Dark com contraste WCAG >= 4.5:1 em pílulas, links, badges e botões). No escopo global do documento (`9.597` nós reportados no audit completo, `9.971` nós no `figcraft-cli info`), restam apenas os achados pré-existentes do protótipo base (`239` `high` e `1` `medium`, ligados a tokens `#1D63ED` em superfícies escuras de telas anteriores e fallback tipográfico headless).
