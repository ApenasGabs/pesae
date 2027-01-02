# Especificação Tela a Tela — Pesaê (Protótipo Oficial)

Este documento detalha a arquitetura de informação, componentes, interações e estados prototipados nas páginas `00` a `08` do arquivo oficial [`Pesaê — Protótipo Oficial`](https://design.apenasgabs.dev/files/5425c075-34ee-4130-81f6-352fefaf325c).

---

## Página 00 — Guia de cores e tipografia (para IA)
- **Frame:** `Guia — cores, tipografia e regras` (`1440×2521`).
- Define a fonte da verdade de tokens (`Tema claro`, `Tema escuro`), escala tipográfica (`Big Shoulders` + `Schibsted Grotesk`), espaçamento (`4px` grid), raios e regras de acessibilidade/ergonomia.

---

## Página 01 — v2 · Home mobile (`412×915`)
- **Frames principais:**
  - `Home v2 — claro — topo (412×915)` & `Home v2 — claro — topo (vidro light)`
  - `Home v2 — claro — rolagem (412×915)`
  - `Home v2 — escuro — topo (412×915)` & `Home v2 — escuro — topo (vidro dark)`
  - `Estado — balança não detectada (412×915)` (+ variantes `vidro light` e `vidro dark`)
  - `Folha — outras formas de registrar (412×915)` (+ variantes `vidro light` e `vidro dark`)
  - `O que mudou na Home` (resumo editorial das melhorias da Home v2)
- **Hierarquia Progressiva:**
  1. **Top Bar:** Pill do perfil ativo (`M Marina v`) + botão `Cloud Sync` + botão `Privacidade` (`***`).
  2. **Macro:** Timestamp e origem (`Hoje, 09:00 · balança OKOK`), Peso Hero (`67,1 kg`, `Big Shoulders 800`), variação (`−0,4 kg desde terça`) e régua graduada com 4 faixas (`Baixo`, `Saudável`, `Sobrepeso`, `Obesidade`).
  3. **Médio:** Card resumo com `IMC`, `Gordura` e `Músculo`, link `Ver as 22 métricas da medição` e minigráfico `Últimos 30 dias`.
  4. **Acesso rápido & Ações:** Seção `Hoje` (`Água` com `+250 ml`, `Calorias` com `Registrar`), seção `Pets` com atalho discreto `Ver gráfico ›` nos cards dos pets (abrindo **Detalhe & Gráfico do Pet**), CTA fixo `Pesar agora` + botão `...` (`Folha — outras formas de registrar`), e `BottomNav` (4 abas: `Início`, `Histórico`, `Relatório`, `Perfil`).

---

## Página 02 — v2 · Demais telas (`412×915`)
Cada tela possui versão padrão (`412×915`) + variantes `vidro light` e `vidro dark` quando aplicável:
- **Histórico (`Histórico (412×915)`):** Filtros de período/turno, média do período, lista mensal com divisores `1px` e comparação.
- **Relatório (`Relatório — Análise`, `Relatório — Métricas`):** Segmentação Análise vs 22 Métricas, progresso até meta e resumo semanal.
- **Perfil & Balança (`Perfil`, `Perfil › Balança`):** Perfil ativo, atalhos de configuração, pareamento GATT com `OKOK Smart Scale`, simulação e inspetor BLE.
- **Pesagem & Registro (`Pesagem — em andamento`, `Pesagem — resultado`, `Registrar peso manualmente`):** Leitura ao vivo da `OKOK Smart Scale`, resumo pós-pesagem e entrada manual.
- **Pets (`Pets`, `Pesar pet — Thor`, `Detalhe do pet — Thor`, `Detalhe do pet — Estado vazio`):** Lista de pets com lembrete e link `Gráfico e histórico ›`, cálculo automático de tara (no colo vs sozinho) e tela dedicada de detalhe com sparkline, curva de peso por período (`7d`, `30d`, `3 meses`, `1 ano`, `Tudo`, `Data`), linha tracejada de meta, 4 KPIs (`Atual`, `Variação`, `Mínimo`, `Máximo`), histórico `BLE`/`Manual` com exclusão `44×44 px` e atalhos `Pesar [Pet]` / `Editar / Lembrete` (variantes Light, Dark, Vidro Light, Vidro Dark e `< 2` medições).
- **Dados & Sync (`Importar e exportar`, `Google Sheets`):** Exportação/importação CSV do Pesaê, importação OKOK e sincronização `Planilha "Pesaê — Marina"`.

---

## Página 03 — v2 · Abas Principais (`SCR-01..12` · `360×680`)
Paridade completa de telas em `360×680` (Light, Dark e variantes Vidro):
- `SCR-01` Início (Estado Vazio) · `SCR-02` Início (Com Pesagem) · `SCR-03` Histórico
- `SCR-04` Relatório › Análise · `SCR-05` Relatório › Métricas
- `SCR-06` Perfil · `SCR-07` Perfil › Balança · `SCR-08` Perfil › Balança › Inspetor BLE
- `SCR-09` Perfil › Pets · `SCR-10` Perfil › Lembretes e metas · `SCR-11` Perfil › Aparência
- `SCR-12` Perfil › Sobre e privacidade (**Pesaê**, versão, dados locais e algoritmos `openScale` GPLv3)

---

## Página 04 — v2 · Modais & Sheets (`MOD-01..09b, SH-01` · `360×680`)
Bottom-sheets e modais com header/footer fixos e scroll interno (`360×680` Light, Dark e Vidro):
- `MOD-01` Gerenciar Perfis · `MOD-02` Novo / Editar Familiar · `SH-01` Outras formas de registrar
- `MOD-03` Cadastrar / Editar Pet · `MOD-04` Escolher Hábitos
- `MOD-05` Calorias · `MOD-05b` Água · `MOD-05c` Jejum · `MOD-05d` Medidas
- `MOD-06` Gráfico de Tendência (30 dias) · `MOD-07` Google Sheets (`Planilha: Pesaê — Marina`) · `MOD-08` Comparação de Histórico
- `MOD-09` Detalhe & Gráfico do Pet (Light, Dark, Vidro Light e Vidro Dark) · `MOD-09b` Estado Vazio (`< 2` medições) e Filtro `Data` customizado (`Data inicial` / `Data final`)

---

## Página 05 — v2 · Fluxos & Banners (`FLW-01..06, BNR-01..03` · `360×680`)
- `FLW-01` Pesagem em Andamento · `FLW-02` Resultado da Pesagem · `FLW-03` Registro Manual de Peso
- `FLW-04` Detalhes da Medição · `FLW-05` Pesar Pet com Tara · `FLW-06` Importar / Exportar (`Importar CSV do Pesaê`)
- `BNR-01` Scanner Passivo BLE (`chrome://flags`) · `BNR-02` Instalação PWA (`Instalar Pesaê no celular`) · `BNR-03` Atualização Nativa OTA (Capacitor)

---

## Página 06 — Componentes
Component sets reutilizáveis com variantes Light/Dark:
- `BottomNav` · `BottomBar` · `BackButton`

---

## Página 07 — Notas — Antes (referência)
Documentação de referência da V1 (`Antes`) e decisões de reconstrução tokens-first.

---

## Página 08 — v2 · Detalhe do Pet Responsivo (`375×812` & `1440×900`)
Adaptação responsiva do fluxo **Detalhe & Gráfico do Pet** ([`ApenasGabs/pesae#111`](https://github.com/ApenasGabs/pesae/issues/111)) preservando paridade total de recursos em Light e Dark:
- **`Detalhe do Pet — Mobile 375×812 (Light)` & `(Dark)`:** Top bar com título, meta, pills de período (`7d`, `30d`, `3 meses`, `1 ano`, `Tudo`, `Data`), leitura do ponto selecionado, gráfico interativo com linha tracejada da meta, grade 4×1 de KPIs, histórico de pesagens com badges `BLE`/`Manual` e barra inferior fixa (`Editar / Lembrete` + `Pesar Thor`).
- **`Detalhe do Pet — Desktop 1440×900 (Light)` & `(Dark)`:** Modal centralizado (`920×680`) em **2 colunas** sobre backdrop da página `Pets`: coluna esquerda dedicada ao gráfico expandido com curva de tendência + faixa de meta + 4 KPIs (`Atual`, `Variação`, `Mínimo`, `Máximo`); coluna direita dedicada ao sparkline resumido + histórico scrollável com exclusão `44×44 px`; rodapé fixo com `Editar / Lembrete` e `Pesar Thor`.
