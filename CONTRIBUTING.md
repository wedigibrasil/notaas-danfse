# Contribuindo com `@notaas/danfse-viewer`

Obrigado pelo interesse em contribuir com o visualizador open-source do **DANFSe v2.0 (NFS-e Nacional)** mantido pela **[Notaas](https://www.notaas.com.br)**!

## Como contribuir

1. Faça um **fork** do repositório e crie uma branch descritiva a partir da `main`:
   ```bash
   git checkout -b fix/descricao-curta
   ```
2. Instale as dependências:
   ```bash
   npm install
   ```
3. Implemente sua alteração acompanhada de **testes unitários** em `src/parser.test.ts` (ou novo arquivo `*.test.ts`).
4. Valide build e testes localmente antes de abrir o Pull Request:
   ```bash
   npm run build
   npm test
   ```
5. Abra um **Pull Request** descrevendo claramente o problema resolvido, a referência da Nota Técnica (quando aplicável) e, se possível, um trecho de XML anonimizado que reproduza o cenário.

## Diretrizes importantes

- **Privacidade / LGPD:** nunca submeta XMLs reais de clientes ou dados fiscais sensíveis (CNPJs reais, chaves de acesso reais, nomes/endereços reais) em issues, testes ou PRs. Utilize sempre dados sintéticos/anonimizados.
- **Zero Node.js Dependency:** a biblioteca deve continuar funcionando nativamente em navegadores, Node.js e Edge Functions (sem depender de `fs`, `path` ou módulos exclusivos do Node.js).
- **Compatibilidade:** preserve retrocompatibilidade das interfaces públicas (`DanfseXmlParser`, `DanfseHtmlBuilder`, `DanfseData`, `DanfseParserOptions`, `DanfseBuildOptions`).

## Reportando bugs ou novas Notas Técnicas

Abra uma [Issue no GitHub](https://github.com/wedigibrasil/notaas-danfse/issues) informando:
- Versão instalada de `@notaas/danfse-viewer`;
- Trecho anonimizado do XML;
- Comportamento atual vs. comportamento esperado (com seção da NT-008 / NT-009, se aplicável).
