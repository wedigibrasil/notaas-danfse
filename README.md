# @notaas/danfse-viewer 🚀

[![NPM Version](https://img.shields.io/npm/v/@notaas/danfse-viewer?color=indigo)](https://www.npmjs.com/package/@notaas/danfse-viewer)
[![NPM Downloads](https://img.shields.io/npm/dm/@notaas/danfse-viewer?color=teal)](https://www.npmjs.com/package/@notaas/danfse-viewer)
[![License](https://img.shields.io/npm/l/@notaas/danfse-viewer?color=blue)](https://github.com/wedigibrasil/notaas-danfse/blob/main/LICENSE)
[![GitHub Repository](https://img.shields.io/badge/GitHub-Repository-black?logo=github)](https://github.com/wedigibrasil/notaas-danfse)

O parser de XML e visualizador de referência, **100% open-source**, para o **DANFSe v2.0** da **NFS-e Nacional** — atualizado para as **Notas Técnicas NT-008 (v1.02) e NT-009 (Reforma Tributária — IBS/CBS)**, **CNPJ Alfanumérico** e **CAEPF**.

Gere representações visuais em HTML e PDF a partir de XMLs autorizados do Portal Nacional da NFS-e de forma autônoma, sem depender de APIs governamentais ou de terceiros. Totalmente compatível com **navegadores**, **Node.js** e **Edge Functions** (Cloudflare Workers / Vercel Edge).

---

## 📢 Renderização Autônoma do DANFSe (Sem Dependência do ADN)

Com o sobrestamento/desligamento da API pública do Visualizador oficial do Portal Nacional da NFS-e (ADN), sistemas emissores, ERPs e plataformas fiscais precisam gerar o DANFSe localmente a partir do XML autorizado.

Esta biblioteca foi desenvolvida e mantida pela **[Notaas](https://www.notaas.com.br)** para servir como a implementação open-source de referência para a comunidade brasileira — rápida, gratuita, testada em produção e sempre alinhada às Notas Técnicas da SE/CGNFS-e.

> 💡 **Precisa de uma infraestrutura fiscal completa, escalável e resiliente?**
> A plataforma **[Notaas](https://www.notaas.com.br)** oferece APIs de alta performance para emissão, consulta, cancelamento e gestão de NFS-e Nacional (pronta para a Reforma Tributária IBS/CBS e CNPJ Alfanumérico) com geração distribuída de PDFs e suporte dedicado.

---

## 🖥️ Demonstração Online

Teste a renderização do seu XML agora mesmo de forma visual e gratuita no nosso demonstrador oficial:

🔗 **[Visualizador DANFSe Online — danfse.notaas.com.br](https://danfse.notaas.com.br)**

---

## ✨ Características Principais

- **Conformidade com NT-008 (v1.02) e NT-009 (Reforma Tributária — IBS/CBS)**:
  - Layout A4 fiel às especificações da NT-008 v1.02 (bordas, tipografia, QR Code, cabeçalho oficial, canhoto e supressão automática de blocos/campos omitidos).
  - Merge completo dos blocos `<IBSCBS>` (`infNFSe` + `DPS.infDPS`), combinando os dados submetidos pelo emissor com os valores apurados pela SEFIN.
  - Suporte ao leiaute da **NT-009**: leitura de `CST` e `cClassTrib` diretamente sob `<trib>` (com ou sem `<gIBSCBS>`) e suporte a `<vAjusteBC><vAjusteBCISSQN>` sem dupla contagem com `vCalcDR`/`vDR`.
  - Diferenciação rigorosa entre valor zero legítimo (`0,00%` / `R$ 0,00`) e campo ausente (`-`), além de formatação pt-BR nos Totais Aproximados de Tributos (Lei nº 12.741/2012).
- **CNPJ Alfanumérico & CAEPF**:
  - Formatação nativa do novo **CNPJ Alfanumérico** (14 caracteres alfanuméricos, padrão RFB).
  - Extração, formatação e exibição automática do **CAEPF** do prestador no DANFSe.
- **5.571 Municípios do IBGE Embutidos**:
  - Dicionário estático completo de municípios do IBGE integrado para resolver nome e UF a partir do código `cMun`, mesmo quando o XML omite `<xLocEmi>` — com suporte a callback customizado via `DanfseParserOptions`.
- **Compatível com XMLs com Namespaces**:
  - Leitura transparente de XMLs com prefixos de namespace (ex.: `<ns2:NFSe>`) via `fast-xml-parser` (`removeNSPrefix`).
- **Zero Dependência de Node.js**:
  - Utiliza ativos em base64 (como o logotipo oficial do SNNFSE), livre de `fs` ou chamadas nativas. Roda no browser, Node.js, Cloudflare Workers e Vercel Edge.
- **Extensível via OOP & TypeScript**:
  - Arquitetura orientada a objetos com tipagem forte (`DanfseData`, `DanfsePrestador`, `DanfseParserOptions`), permitindo estender o parser ou o builder HTML por herança e polimorfismo.

---

## 📋 Matriz de Compatibilidade Técnica

| Especificação / Recurso | Status | Versão |
| :--- | :---: | :---: |
| DANFSe v2.0 — **NT-008 v1.02** (layout A4, bordas, supressões, PIS/COFINS) | ✅ | `v1.0.7+` |
| Dicionário IBGE (5.571 municípios) + `DanfseParserOptions` | ✅ | `v1.0.9+` |
| Reforma Tributária — Merge `<IBSCBS>` (`infNFSe` + `infDPS`) e zero estrito | ✅ | `v1.0.10+` |
| **NT-009** (`CST`/`cClassTrib` sob `<trib>` e `vAjusteBC`/`vAjusteBCISSQN`) | ✅ | `v1.0.11+` |
| **CNPJ Alfanumérico** (padrão RFB) e **CAEPF** no prestador | ✅ | `v1.0.11+` |
| XMLs com prefixos de namespace (`ns2:NFSe`, etc.) | ✅ | `v1.0.11+` |
| Opções de renderização (`canhoto`, `situacao`) + sanitização de `&` e `maxXmlBytes` | ✅ | `v1.0.12+` |

---

## 📦 Instalação

```bash
npm install @notaas/danfse-viewer
```

---

## 🚀 Exemplo de Uso Rápido (TypeScript)

```typescript
import { DanfseXmlParser, DanfseHtmlBuilder } from '@notaas/danfse-viewer';

const xmlString = `<?xml version="1.0" encoding="utf-8"?><NFSe ...>...</NFSe>`;

// 1. Instanciar o Parser e processar os dados
const parser = new DanfseXmlParser();
const data = await parser.parse(xmlString);

// 2. Gerar o código HTML completo do DANFSe
const builder = new DanfseHtmlBuilder();
const html = builder.build(data);

// Opcional: ocultar canhoto ou informar situação recebida por evento separado
const htmlSemCanhotoCancelada = builder.build(data, {
    canhoto: false,
    situacao: 'cancelada', // 'valida' | 'substituida' | 'cancelada'
});

// 3. Exibir no browser ou enviar para o Puppeteer / Playwright gerar PDF
document.getElementById('danfse-container')!.innerHTML = html;
```

### Resolução customizada de municípios IBGE e limite de tamanho do XML (opcional)

A biblioteca já traz os **5.571 municípios do IBGE** embutidos, sanitiza automaticamente `&` solto em XMLs de prefeituras e aplica um limite padrão de **5 MiB** (`maxXmlBytes`). Caso queira customizar:

```typescript
import { DanfseXmlParser } from '@notaas/danfse-viewer';

const parser = new DanfseXmlParser();
const data = await parser.parse(xmlString, {
    maxXmlBytes: 2 * 1024 * 1024, // 2 MiB (use 0 ou Infinity para desabilitar)
    resolveIbgeName: (cMun) => {
        if (cMun === '3550308') return { xMun: 'São Paulo', uf: 'SP' };
        return undefined; // faz fallback para o dicionário IBGE embutido
    },
});
```

---

## 🛠️ Customização e Extensibilidade (OOP & Polimorfismo)

A biblioteca expõe classes base que você pode herdar para adicionar comportamentos customizados.

### Exemplo: Customizando o Builder HTML para mudar o tema/cores

```typescript
import { DanfseHtmlBuilder, DanfseData } from '@notaas/danfse-viewer';

// Herdando da classe base e aplicando Polimorfismo no método build
class CustomDanfseBuilder extends DanfseHtmlBuilder {
    // Sobrescrevendo o método build para injetar CSS customizado
    public override build(data: DanfseData): string {
        const baseHtml = super.build(data);

        // Injeta estilos personalizados para adequar à marca da sua empresa
        const customStyles = `
            <style>
                .danfse-container { font-family: 'Inter', sans-serif; }
                .bg-cinza { background-color: #f3f4f6 !important; }
                .lbl { color: #4b5563; font-weight: 600; }
            </style>
        `;

        return baseHtml.replace('</head>', `${customStyles}</head>`);
    }
}

const customBuilder = new CustomDanfseBuilder();
const customHtml = customBuilder.build(data);
```

---

## 🧪 Desenvolvimento e Testes

```bash
# Instalar dependências
npm install

# Executar suíte de testes unitários (Vitest)
npm test

# Compilar TypeScript para dist/
npm run build
```

---

## 📄 Licença

Distribuído sob a licença MIT. Consulte `LICENSE` para obter mais informações.

Desenvolvido e mantido com ❤️ pela **[Notaas](https://www.notaas.com.br)** — API de NFS-e Nacional para desenvolvedores.
