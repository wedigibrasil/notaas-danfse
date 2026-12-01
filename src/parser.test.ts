import { describe, it, expect } from 'vitest';
import { DanfseXmlParser } from './parser.js';
import { DanfseHtmlBuilder } from './builder.js';

// toLocaleString('pt-BR', { style: 'currency', ... }) usa NBSP (U+00A0) entre "R$" e o
// número, não um espaço comum — normaliza pra evitar comparações frágeis quebrando por
// causa de um caractere invisível.
function normSpace(s: string): string {
  return s.replace(/ /g, ' ');
}

// XML sintético (dados fictícios), mas com a mesma estrutura de uma NFS-e real autorizada
// pela SEFIN pós-Reforma Tributária: dois blocos <IBSCBS> (um calculado por ela em
// infNFSe, outro ecoando o que o emissor submeteu em DPS.infDPS) e alíquotas/valores
// municipais do IBS legitimamente zerados.
const SAMPLE_XML = `<?xml version="1.0" encoding="utf-8"?>
<NFSe>
  <infNFSe Id="NFS00000000000000000000000000000000000000000000001">
    <ambGer>2</ambGer>
    <cStat>100</cStat>
    <nNFSe>1</nNFSe>
    <dhProc>2026-01-01T10:00:00-03:00</dhProc>
    <emit>
      <CNPJ>11222333000181</CNPJ>
      <xNome>EMPRESA TESTE LTDA</xNome>
      <enderNac><xLgr>Rua Teste</xLgr><nro>1</nro><cMun>4106902</cMun><UF>PR</UF><CEP>80000000</CEP></enderNac>
      <fone>41999990000</fone>
      <email>teste@example.com</email>
    </emit>
    <valores><vLiq>100.00</vLiq></valores>
    <IBSCBS>
      <cLocalidadeIncid>4106902</cLocalidadeIncid>
      <xLocalidadeIncid>Curitiba</xLocalidadeIncid>
      <valores>
        <vBC>96.00</vBC>
        <uf><pIBSUF>0.10</pIBSUF><pAliqEfetUF>0.10</pAliqEfetUF></uf>
        <mun><pIBSMun>0.00</pIBSMun><pAliqEfetMun>0.00</pAliqEfetMun></mun>
        <fed><pCBS>0.90</pCBS><pAliqEfetCBS>0.90</pAliqEfetCBS></fed>
      </valores>
      <totCIBS>
        <vTotNF>100.00</vTotNF>
        <gIBS><vIBSTot>0.10</vIBSTot><gIBSUFTot><vIBSUF>0.10</vIBSUF></gIBSUFTot><gIBSMunTot><vIBSMun>0.00</vIBSMun></gIBSMunTot></gIBS>
        <gCBS><vCBS>0.90</vCBS></gCBS>
      </totCIBS>
    </IBSCBS>
    <DPS>
      <infDPS Id="DPS00000000000000000000000000000000000000000001">
        <tpAmb>2</tpAmb>
        <dhEmi>2026-01-01T10:00:00-03:00</dhEmi>
        <dCompet>2026-01-01</dCompet>
        <nDPS>1</nDPS>
        <serie>1</serie>
        <prest><CNPJ>11222333000181</CNPJ></prest>
        <toma><CPF>11122233344</CPF><xNome>CLIENTE TESTE</xNome></toma>
        <serv><cServ><cTribNac>040101</cTribNac><xDescServ>Serviço de teste</xDescServ></cServ></serv>
        <valores>
          <vServPrest><vServ>100.00</vServ></vServPrest>
          <trib>
            <totTrib><pTotTrib><pTotTribFed>10.00</pTotTribFed><pTotTribEst>0.00</pTotTribEst><pTotTribMun>0.00</pTotTribMun></pTotTrib></totTrib>
          </trib>
        </valores>
        <IBSCBS>
          <finNFSe>0</finNFSe>
          <indFinal>0</indFinal>
          <cIndOp>030101</cIndOp>
          <indDest>0</indDest>
          <valores><trib><gIBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></gIBSCBS></trib></valores>
        </IBSCBS>
      </infDPS>
    </DPS>
  </infNFSe>
</NFSe>`;

describe('DanfseXmlParser — merge dos blocos IBSCBS', () => {
  it('combina o IBSCBS calculado pela SEFIN (infNFSe) com o submetido pelo emissor (DPS.infDPS)', async () => {
    const data = await new DanfseXmlParser().parse(SAMPLE_XML);

    // Só existiam no bloco calculado pela SEFIN (infNFSe.IBSCBS).
    expect(normSpace(data.vBCIbs)).toBe('R$ 96,00');
    expect(data.aliqIbs).toBe('0,10% / 0,00%');
    expect(normSpace(data.vIBSTot)).toBe('R$ 0,10');
    expect(normSpace(data.vCBS)).toBe('R$ 0,90');

    // Só existiam no bloco submetido (DPS.infDPS.IBSCBS).
    expect(data.cstClass).toBe('000 / 000001');
    expect(data.indOpLocal).toBe('030101 / 4106902 / Curitiba');
  });
});

describe('DanfseXmlParser — zero legítimo vs. campo ausente', () => {
  it('mostra "0,00%"/"R$ 0,00" quando o XML traz o valor zero explicitamente, não "-"', async () => {
    const data = await new DanfseXmlParser().parse(SAMPLE_XML);

    // pIBSMun/pAliqEfetMun/vIBSMun vêm como "0.00" no XML (alíquota municipal
    // legitimamente zerada) — antes do fix isso virava "-", como se o campo nem
    // existisse.
    expect(data.pAliqEfetMun).toBe('0,00%');
    expect(normSpace(data.vIBSMun)).toBe('R$ 0,00');
  });

  it('ainda mostra "-" quando o campo realmente não vem no XML', async () => {
    const data = await new DanfseXmlParser().parse(SAMPLE_XML);

    // vRetIRRF nunca aparece neste XML de exemplo — deve continuar "-".
    expect(data.vRetIRRF).toBe('-');
  });
});

describe('DanfseXmlParser — "Totais Aproximados dos Tributos" (Lei da Transparência)', () => {
  it('formata em pt-BR (vírgula decimal), igual ao resto do documento', async () => {
    const data = await new DanfseXmlParser().parse(SAMPLE_XML);

    expect(data.infoCompl).toContain('Federais: 10,00%');
    expect(data.infoCompl).toContain('Estaduais: 0,00%');
    expect(data.infoCompl).toContain('Municipais: 0,00%');
    expect(data.infoCompl).not.toMatch(/\d\.\d\d%/); // nunca ponto decimal
  });
});

describe('DanfseXmlParser — v1.0.11 (NT-009, CNPJ alfanumérico, CAEPF e namespace)', () => {
  it('lê CST e cClassTrib diretamente sob <trib> no leiaute NT-009 (sem <gIBSCBS>)', async () => {
    const nt009Xml = SAMPLE_XML.replace(
      '<valores><trib><gIBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></gIBSCBS></trib></valores>',
      '<valores><trib><CST>200</CST><cClassTrib>200046</cClassTrib></trib></valores>'
    );
    const data = await new DanfseXmlParser().parse(nt009Xml);
    expect(data.cstClass).toBe('200 / 200046');
  });

  it('lê CST e cClassTrib sob <trib> quando há <gIBSCBS> com cCredPres após <cClassTrib>', async () => {
    const nt009Xml = SAMPLE_XML.replace(
      '<valores><trib><gIBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></gIBSCBS></trib></valores>',
      '<valores><trib><CST>000</CST><cClassTrib>000001</cClassTrib><gIBSCBS><cCredPres>01</cCredPres></gIBSCBS></trib></valores>'
    );
    const data = await new DanfseXmlParser().parse(nt009Xml);
    expect(data.cstClass).toBe('000 / 000001');
  });

  it('lê <vAjusteBC><vAjusteBCISSQN> (NT-009) quando vCalcDR/vDR estão ausentes e evita dupla contagem quando vCalcDR existe', async () => {
    const semVCalcDR = SAMPLE_XML.replace(
      '<vServPrest><vServ>100.00</vServ></vServPrest>',
      '<vServPrest><vServ>100.00</vServ></vServPrest><vAjusteBC><vAjusteBCISSQN>25.50</vAjusteBCISSQN></vAjusteBC>'
    );
    const data1 = await new DanfseXmlParser().parse(semVCalcDR);
    expect(normSpace(data1.totDedRed)).toBe('R$ 25,50');

    const comVCalcDR = semVCalcDR.replace(
      '<valores><vLiq>100.00</vLiq></valores>',
      '<valores><vCalcDR>25.50</vCalcDR><vLiq>100.00</vLiq></valores>'
    );
    const data2 = await new DanfseXmlParser().parse(comVCalcDR);
    expect(normSpace(data2.totDedRed)).toBe('R$ 25,50');
  });

  it('formata CNPJ alfanumérico de 14 caracteres corretamente', async () => {
    const alfaXml = SAMPLE_XML.replace(/11222333000181/g, '12ABC345000199');
    const data = await new DanfseXmlParser().parse(alfaXml);
    expect(data.prestador.doc).toBe('12.ABC.345/0001-99');
  });

  it('extrai e renderiza CAEPF do prestador no DanfseHtmlBuilder', async () => {
    const caepfXml = SAMPLE_XML.replace(
      '<prest><CNPJ>11222333000181</CNPJ></prest>',
      '<prest><CPF>11122233344</CPF><CAEPF>12345678901234</CAEPF><IM>9988</IM></prest>'
    );
    const data = await new DanfseXmlParser().parse(caepfXml);
    expect(data.prestador.CAEPF).toBe('123.456.789/012-34');
    const html = new DanfseHtmlBuilder().build(data);
    expect(html).toContain('Indicador Municipal (Inscrição) / CAEPF');
    expect(html).toContain('9988 · CAEPF: 123.456.789/012-34');
  });

  it('suporta XML com prefixo de namespace (ex.: ns2:NFSe)', async () => {
    const nsXml = `<?xml version="1.0" encoding="utf-8"?>
      <ns2:NFSe xmlns:ns2="http://www.sped.fazenda.gov.br/nfse">
        <ns2:infNFSe Id="NFS00000000000000000000000000000000000000000000001">
          <ns2:ambGer>2</ns2:ambGer><ns2:cStat>100</ns2:cStat><ns2:nNFSe>1</ns2:nNFSe>
          <ns2:DPS><ns2:infDPS><ns2:IBSCBS><ns2:valores><ns2:trib><ns2:CST>200</ns2:CST><ns2:cClassTrib>200046</ns2:cClassTrib></ns2:trib></ns2:valores></ns2:IBSCBS></ns2:infDPS></ns2:DPS>
        </ns2:infNFSe>
      </ns2:NFSe>`;
    const data = await new DanfseXmlParser().parse(nsXml);
    expect(data.cstClass).toBe('200 / 200046');
  });
});

describe('DanfseXmlParser & DanfseHtmlBuilder — v1.0.12 (DanfseBuildOptions, sanitização & e maxXmlBytes)', () => {
  it('permite ocultar o canhoto via options.canhoto = false', async () => {
    const data = await new DanfseXmlParser().parse(SAMPLE_XML);
    const comCanhoto = new DanfseHtmlBuilder().build(data);
    const semCanhoto = new DanfseHtmlBuilder().build(data, { canhoto: false });

    expect(comCanhoto).toContain('<table class="canhoto-table">');
    expect(semCanhoto).not.toContain('<table class="canhoto-table">');
  });

  it('permite sobrescrever situação visual (cancelada, substituida, valida) via options.situacao', async () => {
    const data = await new DanfseXmlParser().parse(SAMPLE_XML);
    const builder = new DanfseHtmlBuilder();

    const htmlCancelada = builder.build(data, { situacao: 'cancelada' });
    expect(htmlCancelada).toMatch(/<div class="folha[^"]*cancelada[^"]*">/);
    expect(htmlCancelada).not.toMatch(/<div class="folha[^"]*substituida[^"]*">/);

    const htmlSubstituida = builder.build(data, { situacao: 'substituida' });
    expect(htmlSubstituida).toMatch(/<div class="folha[^"]*substituida[^"]*">/);
    expect(htmlSubstituida).not.toMatch(/<div class="folha[^"]*cancelada[^"]*">/);

    const htmlValida = builder.build({ ...data, cancelada: true, substituida: true }, { situacao: 'valida' });
    expect(htmlValida).not.toMatch(/<div class="folha[^"]*cancelada[^"]*">/);
    expect(htmlValida).not.toMatch(/<div class="folha[^"]*substituida[^"]*">/);
  });

  it('sanitiza "&" não-escapado no XML preservando entidades XML válidas', async () => {
    const dirtyXml = SAMPLE_XML.replace(
      '<xNome>EMPRESA TESTE LTDA</xNome>',
      '<xNome>A & B P&D &amp; Consultoria &quot;Pro&quot;</xNome>'
    );
    const data = await new DanfseXmlParser().parse(dirtyXml);
    expect(data.prestador.xNome).toBe('A & B P&D & Consultoria "Pro"');
  });

  it('rejeita XML acima do limite configurado em options.maxXmlBytes', async () => {
    const parser = new DanfseXmlParser();
    await expect(parser.parse(SAMPLE_XML, { maxXmlBytes: 100 })).rejects.toThrow(
      /tamanho máximo permitido/
    );
  });
});

describe('DanfseXmlParser — totDedRed (precedência sem dupla contagem)', () => {
  it('não duplica quando vDedRed.vDR e valoresNFSe.vCalcDR possuem o mesmo valor (caso produção Goiânia)', async () => {
    const xml = SAMPLE_XML
      .replace(
        '<valores><vLiq>100.00</vLiq></valores>',
        '<valores><vCalcDR>17216.82</vCalcDR><vLiq>100.00</vLiq></valores>'
      )
      .replace(
        '<vServPrest><vServ>100.00</vServ></vServPrest>',
        '<vServPrest><vServ>100.00</vServ></vServPrest><vDedRed><vDR>17216.82</vDR></vDedRed>'
      );
    const data = await new DanfseXmlParser().parse(xml);
    expect(normSpace(data.totDedRed)).toBe('R$ 17.216,82');
  });

  it('usa vDedRed.vDR como fallback quando vCalcDR está ausente', async () => {
    const xml = SAMPLE_XML.replace(
      '<vServPrest><vServ>100.00</vServ></vServPrest>',
      '<vServPrest><vServ>100.00</vServ></vServPrest><vDedRed><vDR>17216.82</vDR></vDedRed>'
    );
    const data = await new DanfseXmlParser().parse(xml);
    expect(normSpace(data.totDedRed)).toBe('R$ 17.216,82');
  });

  it('prioriza vCalcDR quando diverge de vDedRed.vDR', async () => {
    const xml = SAMPLE_XML
      .replace(
        '<valores><vLiq>100.00</vLiq></valores>',
        '<valores><vCalcDR>15000.00</vCalcDR><vLiq>100.00</vLiq></valores>'
      )
      .replace(
        '<vServPrest><vServ>100.00</vServ></vServPrest>',
        '<vServPrest><vServ>100.00</vServ></vServPrest><vDedRed><vDR>17216.82</vDR></vDedRed>'
      );
    const data = await new DanfseXmlParser().parse(xml);
    expect(normSpace(data.totDedRed)).toBe('R$ 15.000,00');
  });

  it('usa vAjusteBC.vAjusteBCISSQN (NT-009) apenas como fallback e prioriza vCalcDR quando ambos existem', async () => {
    const semVCalcDR = SAMPLE_XML.replace(
      '<vServPrest><vServ>100.00</vServ></vServPrest>',
      '<vServPrest><vServ>100.00</vServ></vServPrest><vAjusteBC><vAjusteBCISSQN>320.45</vAjusteBCISSQN></vAjusteBC>'
    );
    const dataSemCalc = await new DanfseXmlParser().parse(semVCalcDR);
    expect(normSpace(dataSemCalc.totDedRed)).toBe('R$ 320,45');

    const comVCalcDR = semVCalcDR.replace(
      '<valores><vLiq>100.00</vLiq></valores>',
      '<valores><vCalcDR>300.00</vCalcDR><vLiq>100.00</vLiq></valores>'
    );
    const dataComCalc = await new DanfseXmlParser().parse(comVCalcDR);
    expect(normSpace(dataComCalc.totDedRed)).toBe('R$ 300,00');
  });

  it('soma vCalcReeRepRes (IBSCBS) ao valor de dedução ISSQN sem duplicar vDR com vCalcDR', async () => {
    const apenasReeRepRes = SAMPLE_XML.replace(
      '<vBC>96.00</vBC>',
      '<vCalcReeRepRes>500.00</vCalcReeRepRes><vBC>96.00</vBC>'
    );
    const dataApenas = await new DanfseXmlParser().parse(apenasReeRepRes);
    expect(normSpace(dataApenas.totDedRed)).toBe('R$ 500,00');

    const comVCalcDREvDR = apenasReeRepRes
      .replace(
        '<valores><vLiq>100.00</vLiq></valores>',
        '<valores><vCalcDR>17216.82</vCalcDR><vLiq>100.00</vLiq></valores>'
      )
      .replace(
        '<vServPrest><vServ>100.00</vServ></vServPrest>',
        '<vServPrest><vServ>100.00</vServ></vServPrest><vDedRed><vDR>17216.82</vDR></vDedRed>'
      );
    const dataCombinado = await new DanfseXmlParser().parse(comVCalcDREvDR);
    expect(normSpace(dataCombinado.totDedRed)).toBe('R$ 17.716,82');

    const comAjusteBC = apenasReeRepRes.replace(
      '<vServPrest><vServ>100.00</vServ></vServPrest>',
      '<vServPrest><vServ>100.00</vServ></vServPrest><vAjusteBC><vAjusteBCISSQN>25.50</vAjusteBCISSQN></vAjusteBC>'
    );
    const dataAjuste = await new DanfseXmlParser().parse(comAjusteBC);
    expect(normSpace(dataAjuste.totDedRed)).toBe('R$ 525,50');
  });

  it('respeita <vCalcDR>0.00</vCalcDR> explícito sem cair no fallback de vDR ou vAjusteBCISSQN', async () => {
    const zeroComVDR = SAMPLE_XML
      .replace(
        '<valores><vLiq>100.00</vLiq></valores>',
        '<valores><vCalcDR>0.00</vCalcDR><vLiq>100.00</vLiq></valores>'
      )
      .replace(
        '<vServPrest><vServ>100.00</vServ></vServPrest>',
        '<vServPrest><vServ>100.00</vServ></vServPrest><vDedRed><vDR>17216.82</vDR></vDedRed>'
      );
    const dataZeroComVDR = await new DanfseXmlParser().parse(zeroComVDR);
    expect(dataZeroComVDR.totDedRed).toBe('-');

    const zeroComAjusteBC = SAMPLE_XML
      .replace(
        '<valores><vLiq>100.00</vLiq></valores>',
        '<valores><vCalcDR>0.00</vCalcDR><vLiq>100.00</vLiq></valores>'
      )
      .replace(
        '<vServPrest><vServ>100.00</vServ></vServPrest>',
        '<vServPrest><vServ>100.00</vServ></vServPrest><vAjusteBC><vAjusteBCISSQN>25.50</vAjusteBCISSQN></vAjusteBC>'
      );
    const dataZeroComAjuste = await new DanfseXmlParser().parse(zeroComAjusteBC);
    expect(dataZeroComAjuste.totDedRed).toBe('-');

    const zeroIsolado = SAMPLE_XML.replace(
      '<valores><vLiq>100.00</vLiq></valores>',
      '<valores><vCalcDR>0.00</vCalcDR><vLiq>100.00</vLiq></valores>'
    );
    const dataZeroIsolado = await new DanfseXmlParser().parse(zeroIsolado);
    expect(dataZeroIsolado.totDedRed).toBe('-');
  });
});
