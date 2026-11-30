# Changelog

Todas as mudanças notáveis deste projeto são documentadas neste arquivo.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e este projeto adere ao [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [1.0.12] - 2026-11-30

### Adicionado
- `DanfseBuildOptions` em `DanfseHtmlBuilder.build(data, options)`:
  - `canhoto?: boolean` para exibir ou ocultar o canhoto sem precisar mutar `DanfseData`.
  - `situacao?: 'valida' | 'substituida' | 'cancelada'` para sobrescrever o estado visual da nota (útil quando cancelamento ou substituição chega em evento separado do XML original).
- Sanitização automática de `&` não-escapado no XML de entrada (preservando entidades XML válidas como `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&#...;` e `&#x...;`).
- Limite configurável de tamanho do XML via `DanfseParserOptions.maxXmlBytes` (padrão: 5 MiB).
- Governança open-source: `LICENSE` (MIT), `CHANGELOG.md` e `CONTRIBUTING.md`.

## [1.0.11] - 2026-11-30

### Adicionado
- Suporte ao leiaute da **NT-009**: leitura de `CST` e `cClassTrib` diretamente sob `<trib>` (com ou sem `<gIBSCBS>`) e fallback para `<vAjusteBC><vAjusteBCISSQN>` sem dupla contagem com `vCalcDR`/`vDR`.
- Formatação de **CNPJ Alfanumérico** (12 caracteres alfanuméricos + 2 dígitos verificadores).
- Extração, formatação e renderização de **CAEPF** no bloco Prestador / Fornecedor.
- Suporte a XMLs com prefixos de namespace (ex.: `<ns2:NFSe>`) via `removeNSPrefix: true`.
- Atualização de `fast-xml-parser` para `^5.12.1` e 6 novos testes unitários.

## [1.0.10] - 2026-08-27

### Corrigido
- Merge completo dos blocos `<IBSCBS>` de `infNFSe` e `DPS.infDPS`, evitando perda dos valores calculados pela SEFIN.
- Diferenciação rigorosa entre zero legítimo (`0,00%` / `R$ 0,00`) e campo ausente (`-`) via `fmtMoneyStrict` e `fmtPctStrict`.
- Formatação pt-BR (vírgula decimal) nos Totais Aproximados dos Tributos (Lei nº 12.741/2012).

### Adicionado
- Suíte de testes unitários automatizados com Vitest (`src/parser.test.ts`).

## [1.0.9] - 2026-08-11

### Adicionado
- Dicionário estático completo com **5.571 municípios do IBGE** (`src/ibge-cities.ts`) e script de sincronização (`scripts/sync-ibge-cities.ts`).
- `DanfseParserOptions` com callback `resolveIbgeName` para resolução customizada de municípios.

## [1.0.8] - 2026-08-05

### Corrigido
- Leitura de `xTribNac` diretamente de `infNFSe` (conforme XSD oficial `TCInfNFSe`) em vez de `cServ`.
- Truncamento `trunc()` ajustado para `...` (3 caracteres) conforme NT-008.

## [1.0.7] - 2026-07-25

### Alterado
- Atualização completa do layout A4 e regras de apuração de PIS/COFINS conforme **Nota Técnica NT-008 v1.02** (bordas 1pt/0,5pt, respiro interno 1,5mm, cabeçalho §2.4.3, QR Code 1,52cm, supressões centralizadas e canhoto com espaçamento de 40pt).

## [1.0.6] - 2026-07-13

### Corrigido
- Tratamento de string para `infoCompl` e mapeamentos de `cStat` e `finNFSe`.
