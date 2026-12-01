/**
 * parser.ts — Parse do XML da NFS-e Nacional → DanfseData
 *
 * Implementação Orientada a Objetos para extração dos campos do XML
 * retornado pelo SNNFSE conforme Nota Técnica NT-008.
 */

import { XMLParser } from 'fast-xml-parser';
import QRCode from 'qrcode';
import type { DanfseData, DanfsePessoa, DanfsePrestador } from './types.js';
import { getIbgeCity } from './ibge-cities.js';

/** Tamanho máximo padrão do XML de entrada (5 MiB) */
export const DEFAULT_MAX_XML_BYTES = 5 * 1024 * 1024;

export interface DanfseParserOptions {
    resolveIbgeName?: (code: string) => { xMun: string; uf: string } | undefined;
    /** Limite máximo em bytes do XML de entrada (padrão: 5 MiB; use `0` ou `Infinity` para desabilitar) */
    maxXmlBytes?: number;
}

const utf8Encoder = new TextEncoder();

function byteLengthUtf8(value: string): number {
    return utf8Encoder.encode(value).byteLength;
}

function sanitizeXmlAmpersands(xml: string): string {
    return xml.replace(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-fA-F]+;)/g, '&amp;');
}

// ─── Helpers do Módulo (Encapsulados) ────────────────────────────────────────

const DASH = '-';

function str(v: unknown): string {
    if (v === undefined || v === null || v === '') return DASH;
    return String(v).trim() || DASH;
}

function toNum(v: unknown): number {
    if (v === undefined || v === null || v === '') return 0;
    const n = Number(v);
    return isNaN(n) ? 0 : n;
}

function parseOptNum(v: unknown): number | undefined {
    if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
    if (typeof v !== 'string') return undefined;
    const trimmed = v.trim();
    if (trimmed === '') return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : undefined;
}

function fmtMoney(v: unknown): string {
    const n = toNum(v);
    if (n === 0) return DASH;
    return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function fmtPct(v: unknown): string {
    const n = toNum(v);
    if (n === 0) return DASH;
    return `${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}%`;
}

// Variante "estrita" pra campos que vêm DIRETO de um elemento do XML (nunca uma soma
// computada) — aqui dá pra distinguir de verdade "campo ausente" (undefined, "não se
// aplica") de "campo presente com 0.00" (um valor real, ex.: alíquota municipal do IBS
// zerada nesse município). fmtMoney/fmtPct tratam zero como ausente de propósito: em
// campos SOMADOS (totDedRed, vRetCSLL, exclRedBC...) um resultado zero é, na prática,
// "nada a mostrar" tanto quanto "ausente" — não dá pra distinguir os dois depois de
// somar, e o Portal Nacional também mostra "-" nesses casos, não "R$ 0,00". Usar a
// variante estrita nesses campos SOMADOS seria pior, não melhor.
function fmtMoneyStrict(v: unknown): string {
    if (v === undefined || v === null || v === '') return DASH;
    const n = toNum(v);
    return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function fmtPctStrict(v: unknown): string {
    if (v === undefined || v === null || v === '') return DASH;
    const n = toNum(v);
    return `${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}%`;
}

function fmtCnpj(raw: string): string {
    const clean = raw.trim().replace(/[^0-9A-Za-z]/g, '').toUpperCase();
    if (!/^[0-9A-Z]{12}\d{2}$/.test(clean)) return raw;
    return `${clean.slice(0,2)}.${clean.slice(2,5)}.${clean.slice(5,8)}/${clean.slice(8,12)}-${clean.slice(12)}`;
}

function fmtCaepf(raw: string): string | undefined {
    const d = raw.replace(/\D/g, '');
    if (d.length !== 14) return undefined;
    return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}/${d.slice(9,12)}-${d.slice(12)}`;
}

function fmtCpf(raw: string): string {
    const d = raw.replace(/\D/g, '');
    if (d.length !== 11) return raw;
    return `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9)}`;
}

function fmtCep(raw: string): string {
    const d = raw.replace(/\D/g, '');
    if (d.length !== 8) return raw;
    return `${d.slice(0,2)}.${d.slice(2,5)}-${d.slice(5)}`;
}

function fmtDate(v: unknown): string {
    const s = String(v || '');
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return str(v);
    return `${m[3]}/${m[2]}/${m[1]}`;
}

function fmtDateTime(v: unknown): string {
    const s = String(v || '');
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T?(\d{2}):(\d{2}):(\d{2})/);
    if (!m) return str(v);
    return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}:${m[6]}`;
}

function trunc(s: string, maxLen: number): string {
    if (s === DASH || s.length <= maxLen) return s;
    return s.slice(0, maxLen - 3) + '...';
}

function get(obj: Record<string, unknown>, path: string): unknown {
    const parts = path.split('.');
    let cur: unknown = obj;
    for (const p of parts) {
        if (cur == null || typeof cur !== 'object') return undefined;
        cur = (cur as Record<string, unknown>)[p];
    }
    return cur;
}

// ─── Domínios e Mapeamentos ──────────────────────────────────────────────────

const CSTAT_MAP: Record<string, string> = {
    '100': 'NFS-e Gerada',
    '102': 'NFS-e de Decisão Judicial',
    '103': 'NFS-e Avulsa',
    '107': 'NFS-e MEI',
};

const FIN_NFSE_MAP: Record<string, string> = {
    '0': 'NFS-e regular',
};

// TSAmbGeradorNFSe: 1=Prefeitura | 2=Sistema Nacional da NFS-e
const AMB_GER_MAP: Record<string, string> = {
    '1': 'Prefeitura',
    '2': 'Sistema Nacional da NFS-e',
};

const TP_AMB_MAP: Record<string, string> = {
    '1': 'Produção',
    '2': 'Homologação',
};

const EMIT_MAP: Record<string, string> = {
    '1': 'Prestador',
    '2': 'Tomador',
    '3': 'Intermediário',
};

const TRIB_ISSQN_MAP: Record<string, string> = {
    '1': 'Operação Tributável',
    '2': 'Imunidade',
    '3': 'Exportação de Serviço',
    '4': 'Não Incidência',
};

const RET_ISSQN_MAP: Record<string, string> = {
    '1': 'Não Retido',
    '2': 'Retido pelo Tomador',
    '3': 'Retido pelo Intermediário',
};

const OP_SIMP_NAC_MAP: Record<string, string> = {
    '1': 'Não Optante',
    '2': 'Optante - Microempreendedor Individual (MEI)',
    '3': 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)',
};

// TSRegimeApuracaoSimpNac (XSD v1.01): regime de apuração para optante ME/EPP (opSimpNac=3)
const REG_AP_TRIB_SN_MAP: Record<string, string> = {
    '1': 'Tributos federais e municipal pelo SN',
    '2': 'Tributos federais pelo SN, ISSQN por fora',
    '3': 'Tributos federais e municipal por fora do SN',
};

// TSRegEspTrib (XSD v1.01): 0=Nenhum 1=Cooperativa 2=Estimativa 3=MicroempresaMunicipal
//   4=Notário/Registrador 5=ProfissionalAutônomo 6=SociedadeProfissionais 9=Outros
const REG_ESP_TRIB_MAP: Record<string, string> = {
    '0': 'Nenhum',
    '1': 'Ato Cooperado (Cooperativa)',
    '2': 'Estimativa',
    '3': 'Microempresa Municipal',
    '4': 'Notário ou Registrador',
    '5': 'Profissional Autônomo',
    '6': 'Sociedade de Profissionais',
    '9': 'Outros',
};

// TSTipoImunidade (XSD v1.01) — art. 150 CF88; 0=tipo não informado na nota de origem
const TP_IMUNIDADE_MAP: Record<string, string> = {
    '0': 'Imunidade (tipo não informado na nota de origem)',
    '1': 'Patrimônio, renda ou serviço, uns dos outros',
    '2': 'Templos de qualquer culto',
    '3': 'Patrimônio, renda ou serviço dos partidos políticos',
    '4': 'Livros, jornais, periódicos e papel destinado à sua impressão',
    '5': 'Fonogramas e videofonogramas musicais',
};

// TBMISSQN (XSD v1.01): 1=Isenção 2=Redução BC% 3=Redução BC R$ 4=Alíquota Diferenciada
const TP_BM_MAP: Record<string, string> = {
    '1': 'Isenção',
    '2': 'Redução da BC em %',
    '3': 'Redução da BC em R$',
    '4': 'Alíquota Diferenciada',
};

const TP_SUSP_MAP: Record<string, string> = {
    '1': 'Exigibilidade Suspensa por Decisão Judicial',
    '2': 'Exigibilidade Suspensa por Processo Administrativo',
};

// TSTipoRetPISCofins (XSD v1.01): enum 0-9
const TP_RET_PIS_COFINS_MAP: Record<string, string> = {
    '0': 'PIS/COFINS/CSLL Não Retidos',
    '1': 'PIS/COFINS Retidos',
    '2': 'PIS/COFINS Não Retidos',
    '3': 'PIS/COFINS/CSLL Retidos',
    '4': 'PIS/COFINS Retidos, CSLL Não Retido',
    '5': 'PIS Retido, COFINS/CSLL Não Retido',
    '6': 'COFINS Retido, PIS/CSLL Não Retido',
    '7': 'PIS Não Retido, COFINS/CSLL Retidos',
    '8': 'PIS/COFINS Não Retidos, CSLL Retido',
    '9': 'COFINS Não Retido, PIS/CSLL Retidos',
};

// ─── Estrutura de Classes (OOP) ──────────────────────────────────────────────

export type IbgeLookup = Map<string, { name: string; uf: string }>;

export abstract class BaseParser {
    protected xmlParser: XMLParser;

    constructor() {
        this.xmlParser = new XMLParser({
            ignoreAttributes:    false,
            attributeNamePrefix: '@_',
            removeNSPrefix:      true,
            parseTagValue:       false,
            parseAttributeValue: false,
            trimValues:          true,
        });
    }

    public abstract parse(xml: string, ibgeLookup?: IbgeLookup): Promise<unknown>;
}

export class DanfseXmlParser extends BaseParser {
    private munLookup: Map<string, { xMun: string; uf: string }> = new Map();

    constructor() {
        super();
    }

    private extractDoc(pessoa: Record<string, unknown>): string {
        const cnpj = pessoa.CNPJ as string | undefined;
        if (cnpj) return fmtCnpj(String(cnpj));
        const cpf = pessoa.CPF as string | undefined;
        if (cpf) return fmtCpf(String(cpf));
        const nif = pessoa.NIF as string | undefined;
        if (nif) return str(nif);
        return DASH;
    }

    private buildMunLookup(infNFSe: Record<string, unknown>, emit: Record<string, unknown>, options?: DanfseParserOptions): void {
        this.munLookup.clear();

        const resolveCity = (code: string, xmlName?: string, xmlUf?: string): { xMun: string; uf: string } => {
            const custom = options?.resolveIbgeName?.(code);
            if (custom?.xMun) return custom;
            const ibge = getIbgeCity(code);
            if (ibge?.xMun) return ibge;
            return {
                xMun: xmlName || '',
                uf: xmlUf || this.resolveUfFromCMun(code),
            };
        };

        const emitEnd = emit.enderNac as Record<string, unknown> | undefined;
        const cMunEmit = String(emitEnd?.cMun || '');
        if (cMunEmit) {
            const resolved = resolveCity(cMunEmit, String(infNFSe.xLocEmi || emitEnd?.xMun || ''), String(emitEnd?.UF || ''));
            this.munLookup.set(cMunEmit, resolved);
        }

        const dps = (infNFSe.DPS as Record<string, unknown> | undefined) || {};
        const infDPS = ((dps as Record<string, unknown>).infDPS as Record<string, unknown> | undefined) || dps;
        const serv = ((infDPS as Record<string, unknown>).serv as Record<string, unknown> | undefined) || {};
        const locPrest = ((serv as Record<string, unknown>).locPrest as Record<string, unknown> | undefined) || {};
        const cLocPrest = String((locPrest as Record<string, unknown>).cLocPrestacao || '');
        if (cLocPrest) {
            const resolved = resolveCity(cLocPrest, String(infNFSe.xLocPrestacao || ''));
            this.munLookup.set(cLocPrest, resolved);
        }

        const cLocIncid = String(infNFSe.cLocIncid || '');
        if (cLocIncid) {
            const resolved = resolveCity(cLocIncid, String(infNFSe.xLocIncid || ''));
            this.munLookup.set(cLocIncid, resolved);
        }
    }

    private resolveUfFromCMun(cMun: string): string {
        const UF_MAP: Record<string, string> = {
            '11':'RO','12':'AC','13':'AM','14':'RR','15':'PA','16':'AP','17':'TO',
            '21':'MA','22':'PI','23':'CE','24':'RN','25':'PB','26':'PE','27':'AL','28':'SE','29':'BA',
            '31':'MG','32':'ES','33':'RJ','35':'SP',
            '41':'PR','42':'SC','43':'RS',
            '50':'MS','51':'MT','52':'GO','53':'DF',
        };
        return UF_MAP[cMun.slice(0, 2)] || '';
    }

    private extractEndereco(pessoa: Record<string, unknown>): { municipioUf: string; ibgeCep: string; endereco: string } {
        const end = pessoa.end as Record<string, unknown> | undefined;
        const enderNac = pessoa.enderNac as Record<string, unknown> | undefined;

        const endNac = end?.endNac as Record<string, unknown> | undefined || enderNac;
        const endExt = end?.endExt as Record<string, unknown> | undefined;

        let municipioUf = DASH;
        let ibgeCep = DASH;

        if (endNac) {
            const cMun = String(endNac.cMun || '');
            const uf = String(endNac.UF || (end as Record<string, unknown> | undefined)?.UF || '') 
                || this.munLookup.get(cMun)?.uf 
                || this.resolveUfFromCMun(cMun);
            const lookedUp = this.munLookup.get(cMun);
            const xMun = lookedUp?.xMun || String(endNac.xMun || cMun);
            municipioUf = cMun ? `${xMun} / ${uf}` : DASH;
            const cep = String(endNac.CEP || '');
            ibgeCep = cMun ? `${cMun} / ${cep ? fmtCep(cep) : DASH}` : DASH;
        } else if (endExt) {
            municipioUf = str(endExt.xCidade);
            ibgeCep = str(endExt.cEndPost);
        }

        const parts: string[] = [];
        const addrSources = [end, endNac, endExt].filter(Boolean) as Record<string, unknown>[];
        const xLgr = addrSources.find(s => s.xLgr)?.xLgr;
        const nro = addrSources.find(s => s.nro)?.nro;
        const xCpl = addrSources.find(s => s.xCpl)?.xCpl;
        const xBairro = addrSources.find(s => s.xBairro)?.xBairro;
        if (xLgr) parts.push(String(xLgr));
        if (nro) parts.push(String(nro));
        if (xCpl) parts.push(String(xCpl));
        if (xBairro) parts.push(String(xBairro));
        const endereco = parts.length > 0 ? trunc(parts.join(', '), 80) : DASH;

        return { municipioUf, ibgeCep, endereco };
    }

    private extractPessoa(obj: Record<string, unknown> | undefined): DanfsePessoa | null {
        if (!obj) return null;
        const { municipioUf, ibgeCep, endereco } = this.extractEndereco(obj);
        return {
            doc:          this.extractDoc(obj),
            IM:           str(obj.IM),
            fone:         str(obj.fone),
            xNome:        trunc(str(obj.xNome), 80),
            municipioUf:  trunc(municipioUf, 37),
            ibgeCep:      ibgeCep,
            endereco,
            email:        trunc(str(obj.email), 80),
        };
    }

    public async parse(rawXml: string, ibgeLookupOrOptions?: IbgeLookup | DanfseParserOptions): Promise<DanfseData> {
        const ibgeLookup = ibgeLookupOrOptions instanceof Map ? ibgeLookupOrOptions : undefined;
        const options = !(ibgeLookupOrOptions instanceof Map) ? ibgeLookupOrOptions : undefined;

        const maxXmlBytes = options?.maxXmlBytes ?? DEFAULT_MAX_XML_BYTES;
        if (maxXmlBytes > 0 && Number.isFinite(maxXmlBytes)) {
            if (byteLengthUtf8(rawXml) > maxXmlBytes) {
                throw new Error(`XML excede o tamanho máximo permitido (${maxXmlBytes} bytes).`);
            }
        }

        const sanitizedXml = sanitizeXmlAmpersands(rawXml);
        if (maxXmlBytes > 0 && Number.isFinite(maxXmlBytes)) {
            if (byteLengthUtf8(sanitizedXml) > maxXmlBytes) {
                throw new Error(`XML excede o tamanho máximo permitido (${maxXmlBytes} bytes) após sanitização.`);
            }
        }

        const parsed = this.xmlParser.parse(sanitizedXml);
        const nfse = parsed.NFSe || parsed.retNFSe?.NFSe || parsed.NFSeProc?.NFSe || parsed;
        const infNFSe = nfse.infNFSe || nfse;

        let chaveAcesso = String(infNFSe['@_Id'] || infNFSe.id || '');
        if (chaveAcesso.startsWith('NFS')) chaveAcesso = chaveAcesso.slice(3);
        if (chaveAcesso.length !== 50) chaveAcesso = str(chaveAcesso);

        const dps = infNFSe.DPS || {};
        const infDPS = dps.infDPS || dps;
        const emit = infNFSe.emit || {};

        this.buildMunLookup(infNFSe, emit as Record<string, unknown>, options);

        if (ibgeLookup) {
            for (const [code, info] of ibgeLookup) {
                if (!this.munLookup.has(code)) {
                    this.munLookup.set(code, { xMun: info.name, uf: info.uf });
                }
            }
        }

        const prest = infDPS.prest || {};
        const prestRegTrib = prest.regTrib || {};
        const prestMerged: Record<string, unknown> = {
            ...prest,
            xNome: prest.xNome || emit.xNome,
            fone: prest.fone || emit.fone,
            email: prest.email || emit.email,
        };
        const prestEndSrc = prest.end ? prest : emit;
        const prestEnder = this.extractEndereco(prestEndSrc as Record<string, unknown>);

        const rawCaepf = prest.CAEPF ?? emit.CAEPF;
        const formattedCaepf = rawCaepf != null ? fmtCaepf(String(rawCaepf)) : undefined;

        const prestador: DanfsePrestador = {
            doc:          this.extractDoc(prest.CNPJ || prest.CPF ? prest : emit as Record<string, unknown>),
            IM:           str(prest.IM || emit.IM),
            ...(formattedCaepf ? { CAEPF: formattedCaepf } : {}),
            fone:         str(prestMerged.fone),
            xNome:        trunc(str(prestMerged.xNome), 80),
            municipioUf:  trunc(prestEnder.municipioUf, 37),
            ibgeCep:      prestEnder.ibgeCep,
            endereco:     prestEnder.endereco,
            email:        trunc(str(prestMerged.email), 80),
            opSimpNac:    OP_SIMP_NAC_MAP[String(prestRegTrib.opSimpNac)] || str(prestRegTrib.opSimpNac),
            regApTribSN:  REG_AP_TRIB_SN_MAP[String(prestRegTrib.regApTribSN)] || str(prestRegTrib.regApTribSN),
        };

        const toma = infDPS.toma as Record<string, unknown> | undefined;
        const tomador = this.extractPessoa(toma);

        // A NFS-e autorizada traz DOIS blocos <IBSCBS>: um em infNFSe, calculado pela SEFIN
        // (vBC, alíquotas efetivas, totais de IBS/CBS), e outro ecoado dentro de
        // DPS.infDPS — o que o emissor de fato submeteu (finNFSe/indFinal/cIndOp/indDest/
        // CST/cClassTrib). Pegar só um dos dois (como fazia antes, com `||`) descarta o
        // outro inteiro; o Portal Nacional mostra os dois conjuntos de campos juntos, então
        // o parser precisa fazer o merge também.
        const ibscbsNfse = (infNFSe.IBSCBS || {}) as Record<string, unknown>;
        const ibscbsDps = (infDPS.IBSCBS || {}) as Record<string, unknown>;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- resto do parser trata
        // esses blocos como `any` (vindos do fast-xml-parser); manter consistente evita ter
        // que anotar todo o resto dos acessos encadeados abaixo (ibscbsValores.trib.gIBSCBS...).
        const ibscbs: any = {
            ...ibscbsNfse,
            ...ibscbsDps,
            valores: {
                ...(ibscbsNfse.valores as Record<string, unknown> | undefined),
                ...(ibscbsDps.valores as Record<string, unknown> | undefined),
            },
        };
        const dest = ibscbs.dest as Record<string, unknown> | undefined;
        const destinatario = this.extractPessoa(dest);

        let destinatarioIgualTomador = false;
        if (!dest) {
            destinatarioIgualTomador = true;
        } else if (toma) {
            const tomaDoc = this.extractDoc(toma);
            const destDoc = this.extractDoc(dest);
            if (tomaDoc !== DASH && tomaDoc === destDoc) {
                destinatarioIgualTomador = true;
            }
        }

        const interm = infDPS.interm as Record<string, unknown> | undefined;
        const intermediario = this.extractPessoa(interm);

        const serv = infDPS.serv || {};
        const cServ = serv.cServ || {};
        const cTribNac = str(cServ.cTribNac);
        const cTribMun = str(cServ.cTribMun || infNFSe.cTribMun);
        const xTribNac = str(infNFSe.xTribNac);
        const xTribMun = str(infNFSe.xTribMun);
        const descCodTrib = xTribMun !== DASH ? xTribMun : xTribNac;

        const locPrest = serv.locPrest || {};
        const xLocPrestacao = str(infNFSe.xLocPrestacao);
        const cLocPrestacao = String(locPrest.cLocPrestacao || '');
        const ufPrestacao = this.munLookup.get(cLocPrestacao)?.uf || this.resolveUfFromCMun(cLocPrestacao);
        const cPaisPrestacao = str(locPrest.cPaisPrestacao) !== DASH ? str(locPrest.cPaisPrestacao) : 'BR';
        const localPrestacao = trunc(`${xLocPrestacao} / ${ufPrestacao} / ${cPaisPrestacao}`, 42);

        const valores = infDPS.valores || infNFSe.valores || {};
        const trib = valores.trib || {};
        const tribMun = trib.tribMun || {};
        const tribISSQNRaw = String(tribMun.tribISSQN || '');
        const issqnNaoSujeito = tribISSQNRaw === '4';

        const exigSusp = tribMun.exigSusp || {};
        const bm = tribMun.BM || {};
        const vDedRed = valores.vDedRed || {};
        const vAjusteBC = valores.vAjusteBC || {};

        const tribFed = trib.tribFed || {};
        const pisCofins = tribFed.piscofins || tribFed.pisCofins || {};

        const dCompetRaw = String(infDPS.dCompet || '');
        const competYear = parseInt(dCompetRaw.slice(0, 4), 10);
        const exibirPisCofins = !isNaN(competYear) && competYear <= 2026;

        const ibscbsValores = ibscbs.valores || {};
        const ibscbsTrib = ibscbsValores.trib || {};
        const gIBSCBS = ibscbsTrib.gIBSCBS || {};
        const ibsUf = ibscbsValores.uf || {};
        const ibsMun = ibscbsValores.mun || {};
        const ibsFed = ibscbsValores.fed || {};
        const totCIBS = ibscbs.totCIBS || {};
        const gIBS = totCIBS.gIBS || {};
        const gIBSMunTot = gIBS.gIBSMunTot || {};
        const gIBSUFTot = gIBS.gIBSUFTot || {};
        const gCBS = totCIBS.gCBS || {};

        const valoresNFSe = infNFSe.valores || {};
        const valoresDPS = infDPS.valores || {};
        const vServPrest = valoresDPS.vServPrest || valoresNFSe.vServPrest || {};
        const vDescCondIncond = valoresDPS.vDescCondIncond || valoresNFSe.vDescCondIncond || {};

        const infoCompParts: string[] = [];
        const servInfoCompl = (serv.infoCompl || (infNFSe.serv as Record<string, unknown> | undefined)?.infoCompl || infNFSe.infoCompl || {}) as Record<string, unknown>;

        const xInfCompVal = str(servInfoCompl.xInfComp);
        if (xInfCompVal !== DASH) infoCompParts.push(`Inf. Cont.: ${xInfCompVal}`);

        const subst = (infDPS.subst || {}) as Record<string, unknown>;
        const chSubstdaVal = str(subst.chSubstda);
        if (chSubstdaVal !== DASH) infoCompParts.push(`NFS-e Subst.: ${chSubstdaVal}`);

        const docRefVal = str(infDPS.docRef);
        if (docRefVal !== DASH) infoCompParts.push(`Doc. Ref.: ${docRefVal}`);

        const obra = (serv.obra || {}) as Record<string, unknown>;
        const cObraVal = str(obra.cObra);
        if (cObraVal !== DASH) infoCompParts.push(`Cod. Obra: ${cObraVal}`);

        const imovel = (ibscbs.imovel || {}) as Record<string, unknown>;
        const inscImobFiscVal = str(imovel.inscImobFisc);
        if (inscImobFiscVal !== DASH) infoCompParts.push(`Insc. Imob.: ${inscImobFiscVal}`);

        const atvEvento = (serv.atvEvento || {}) as Record<string, unknown>;
        const idAtvEvtVal = str(atvEvento.idAtvEvt);
        if (idAtvEvtVal !== DASH) infoCompParts.push(`Cod. Evt.: ${idAtvEvtVal}`);

        const idDocTecVal = str(infDPS.idDocTec);
        if (idDocTecVal !== DASH) infoCompParts.push(`Doc. Tec.: ${idDocTecVal}`);

        const xPedVal = str(servInfoCompl.xPed);
        if (xPedVal !== DASH) infoCompParts.push(`Núm. Ped.: ${xPedVal}`);

        const xItemPedVal = str(servInfoCompl.xItemPed);
        if (xItemPedVal !== DASH) infoCompParts.push(`Item Ped.: ${xItemPedVal}`);

        const xOutInfVal = str(servInfoCompl.xOutInf);
        if (xOutInfVal !== DASH) infoCompParts.push(`Inf. A. T. Mun.: ${xOutInfVal}`);

        const totTrib = trib.totTrib || valoresNFSe.trib?.totTrib || {};
        const vTotTrib = totTrib.vTotTrib || {};
        const pTotTrib = totTrib.pTotTrib || {};
        if (vTotTrib.vTotTribFed || pTotTrib.pTotTribFed) {
            // `.toFixed(2)` puro sempre usa ponto decimal — o resto do documento usa vírgula
            // (padrão pt-BR); reaproveita fmtMoney/fmtPct, que já formatam certo (e, com o
            // fix acima, mostram "0,00%" de verdade em vez de "-" quando o percentual é
            // legitimamente zero — o que a "Lei da Transparência" exige mostrar sempre).
            // fmtMoneyStrict/fmtPctStrict (não fmtMoney/fmtPct) de propósito: os 3 percentuais
            // são exigidos pela Lei da Transparência e sempre vêm preenchidos no XML — um
            // "0.00" aqui é uma alíquota real zerada (ex.: Estadual/Municipal no nosso caso
            // de teste), não "campo ausente".
            const fed = vTotTrib.vTotTribFed ? fmtMoneyStrict(vTotTrib.vTotTribFed) : fmtPctStrict(pTotTrib.pTotTribFed);
            const est = vTotTrib.vTotTribEst ? fmtMoneyStrict(vTotTrib.vTotTribEst) : fmtPctStrict(pTotTrib.pTotTribEst);
            const mun = vTotTrib.vTotTribMun ? fmtMoneyStrict(vTotTrib.vTotTribMun) : fmtPctStrict(pTotTrib.pTotTribMun);
            infoCompParts.push(`Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Federais: ${fed} ; Estaduais: ${est} ; Municipais: ${mun}`);
        }

        const infoCompl = infoCompParts.join(' | ');

        const emitEnderNac = emit.enderNac || (emit.end as Record<string, unknown> | undefined)?.endNac || {};
        const xLocEmi = String(infNFSe.xLocEmi || (emitEnderNac as Record<string, unknown>).xLocEmi || (emitEnderNac as Record<string, unknown>).xMun || '');
        const emitUf = String((emitEnderNac as Record<string, unknown>).UF || emit.UF || '');
        const municipioStr = xLocEmi ? `Município: ${xLocEmi} / ${emitUf}` : DASH;

        const tpAmbRaw = String(infDPS.tpAmb || infNFSe.tpAmb || '1');
        const cStatRaw = String(infNFSe.cStat || '');
        const cancelada = cStatRaw === '2' || cStatRaw === '102' || cStatRaw === '202';
        const substituida = cStatRaw === '3' || !!subst.chSubstda;

        const qrUrl = chaveAcesso !== DASH
            ? `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chaveAcesso}`
            : '';
        let qrCodeDataUri = '';
        if (qrUrl) {
            try {
                qrCodeDataUri = await QRCode.toDataURL(qrUrl, {
                    width: 150,
                    margin: 0,
                    errorCorrectionLevel: 'M',
                });
            } catch {
                // fallback sem QR
            }
        }

        const exclRedBCNum = toNum(vDescCondIncond.vDescIncond) +
            toNum(get(ibscbsValores as Record<string, unknown>, 'vCalcReeRepRes')) +
            toNum(valoresNFSe.vISSQN) +
            toNum(pisCofins.vPIS || pisCofins.vPis) +
            toNum(pisCofins.vCOFINS || pisCofins.vCofins);

        const totIbsCbsNum = toNum(gIBS.vIBSTot) + toNum(gCBS.vCBS);
        const nNFSe = str(infNFSe.nNFSe);

        return {
            municipio:    municipioStr,
            cTribNac,
            ambGer:       AMB_GER_MAP[String(infNFSe.ambGer)] || str(infNFSe.ambGer),
            tpAmb:        TP_AMB_MAP[tpAmbRaw] || tpAmbRaw,
            qrCodeDataUri,
            chaveAcesso,
            nNFSe,
            dCompet:      fmtDate(infDPS.dCompet),
            dhProc:       fmtDateTime(infNFSe.dhProc),
            nDPS:         str(infDPS.nDPS),
            serie:        str(infDPS.serie),
            dhEmi:        fmtDateTime(infDPS.dhEmi),
            tpEmit:       EMIT_MAP[String(infDPS.tpEmit)] || str(infDPS.tpEmit),
            cStat:        CSTAT_MAP[cStatRaw] || cStatRaw,
            finNFSe:      (() => {
                const raw = str(get(ibscbs as Record<string, unknown>, 'finNFSe') ?? infDPS.finNFSe);
                return FIN_NFSE_MAP[raw] || raw;
            })(),
            prestador,
            tomador,
            destinatario:              destinatarioIgualTomador ? null : destinatario,
            destinatarioIgualTomador,
            intermediario,
            codTrib:      cTribNac !== DASH ? `${cTribNac.replace(/(\d{2})(\d{2})(\d{2})/, '$1.$2.$3')} / ${cTribMun}` : DASH,
            cNBS:         str(cServ.cNBS),
            localPrestacao,
            descCodTrib:  trunc(descCodTrib, 170),
            xDescServ:    trunc(str(cServ.xDescServ || serv.xDescServ), 1300),
            issqnNaoSujeito,
            tribISSQN:    TRIB_ISSQN_MAP[tribISSQNRaw] || str(tribISSQNRaw),
            localIncid:   (() => {
                const cLoc = String(infNFSe.cLocIncid || '');
                // Heurística offline: se o nome do município de incidência não veio no XML, tenta buscar nas cidades do Prestador/Prestação resolvidas
                let xLoc = infNFSe.xLocIncid ? String(infNFSe.xLocIncid) : '';
                if (!xLoc && cLoc) {
                    xLoc = this.munLookup.get(cLoc)?.xMun || '';
                }
                const resolvedXLoc = xLoc ? str(xLoc) : '-';

                const ufIncid = this.munLookup.get(cLoc)?.uf || this.resolveUfFromCMun(cLoc);
                const paisIncid = tribMun.cPaisResult ? String(tribMun.cPaisResult) : '';
                const parts = [resolvedXLoc];
                if (ufIncid) parts.push(ufIncid);
                if (paisIncid) parts.push(paisIncid);
                return trunc(parts.join(' / '), 42);
            })(),
            regEspTrib:   trunc(REG_ESP_TRIB_MAP[String(prestRegTrib.regEspTrib)] || str(prestRegTrib.regEspTrib), 27),
            tpImunidade:  trunc(TP_IMUNIDADE_MAP[String(tribMun.tpImunidade)] || str(tribMun.tpImunidade), 40),
            tpSusp:       trunc(TP_SUSP_MAP[String(exigSusp.tpSusp)] || str(exigSusp.tpSusp), 40),
            nProcesso:    str(exigSusp.nProcesso),
            tpBM:         trunc(TP_BM_MAP[String(valoresNFSe.tpBM)] || str(valoresNFSe.tpBM), 40),
            calcBM:       fmtMoney(valoresNFSe.vCalcBM || bm.vRedBCBM),
            totDedRed:    (() => {
                // Precedência para dedução/redução da BC do ISSQN (evita somar valor declarado na DPS
                // com o equivalente já calculado pela SEFIN em infNFSe.valores.vCalcDR):
                // 1) valoresNFSe.vCalcDR -> 2) vDedRed.vDR -> 3) vAjusteBC.vAjusteBCISSQN (NT-009).
                // Usa parseOptNum + ?? para respeitar <vCalcDR>0.00</vCalcDR> explícito sem cair no fallback.
                // vCalcReeRepRes (infNFSe.IBSCBS.valores) representa reembolso/repasse/ressarcimento
                // calculado no bloco IBSCBS (regime distinto do ISSQN) e é somado ao total.
                const dedRedIssqn =
                    parseOptNum(valoresNFSe.vCalcDR) ??
                    parseOptNum(vDedRed.vDR) ??
                    parseOptNum(vAjusteBC.vAjusteBCISSQN) ??
                    0;
                const reeRepRes = toNum(get(ibscbsValores as Record<string, unknown>, 'vCalcReeRepRes'));
                return fmtMoney(dedRedIssqn + reeRepRes);
            })(),
            vDescIncondISSQN: fmtMoney(vDescCondIncond.vDescIncond),
            vBC:          fmtMoney(valoresNFSe.vBC),
            pAliqAplic:   fmtPct(valoresNFSe.pAliqAplic),
            tpRetISSQN:   RET_ISSQN_MAP[String(tribMun.tpRetISSQN)] || str(tribMun.tpRetISSQN),
            vISSQN:       fmtMoney(valoresNFSe.vISSQN),
            vRetIRRF:     fmtMoney(tribFed.vRetIRRF),
            vRetCP:       fmtMoney(tribFed.vRetCP),
            ...(() => {
                const vRetCSLLNum = toNum(tribFed.vRetCSLL);
                const vPisNum = toNum(pisCofins.vPis || pisCofins.vPIS);
                const vCofinsNum = toNum(pisCofins.vCofins || pisCofins.vCOFINS);
                const tpRetRaw = String(pisCofins.tpRetPisCofins || '');
                const isRetido = tpRetRaw === '1';

                const vRetCSLLFinal = isRetido ? (vRetCSLLNum + vPisNum + vCofinsNum) : vRetCSLLNum;
                const vPisFinal = isRetido ? 0 : vPisNum;
                const vCofinsFinal = isRetido ? 0 : vCofinsNum;

                return {
                    vRetCSLL: fmtMoney(vRetCSLLFinal),
                    vPis: fmtMoney(vPisFinal),
                    vCofins: fmtMoney(vCofinsFinal),
                };
            })(),
            exibirPisCofins,
            tpRetPisCofins: trunc(TP_RET_PIS_COFINS_MAP[String(pisCofins.tpRetPisCofins)] || str(pisCofins.tpRetPisCofins), 35),
            cstClass:     `${str(gIBSCBS.CST ?? ibscbsTrib.CST)} / ${str(gIBSCBS.cClassTrib ?? ibscbsTrib.cClassTrib)}`,
            // Antes do merge do IBSCBS acima, cIndOp (infDPS) e cLocalidadeIncid/xLocalidadeIncid
            // (infNFSe) vinham de blocos diferentes que a lib não juntava — daí o fallback
            // manual pra infNFSe.IBSCBS aqui. Com `ibscbs` já mesclado, não precisa mais.
            indOpLocal:   trunc(`${str(ibscbs.cIndOp)} / ${str(ibscbs.cLocalidadeIncid)} / ${str(ibscbs.xLocalidadeIncid)}`, 56),
            exclRedBC:    fmtMoney(exclRedBCNum || undefined),
            vBCIbs:       fmtMoneyStrict(ibscbsValores.vBC),
            redAliq:      `${fmtPctStrict(ibsUf.pRedAliqUF)} / ${fmtPctStrict(ibsMun.pRedAliqMun)} / ${fmtPctStrict(ibsFed.pRedAliqCBS)}`,
            aliqIbs:      `${fmtPctStrict(ibsUf.pIBSUF)} / ${fmtPctStrict(ibsMun.pIBSMun)}`,
            pAliqEfetMun: fmtPctStrict(ibsMun.pAliqEfetMun),
            vIBSMun:      fmtMoneyStrict(gIBSMunTot.vIBSMun),
            pAliqEfetUF:  fmtPctStrict(ibsUf.pAliqEfetUF),
            vIBSUF:       fmtMoneyStrict(gIBSUFTot.vIBSUF),
            vIBSTot:      fmtMoneyStrict(gIBS.vIBSTot),
            pCBS:         fmtPctStrict(ibsFed.pCBS),
            pAliqEfetCBS: fmtPctStrict(ibsFed.pAliqEfetCBS),
            vCBS:         fmtMoneyStrict(gCBS.vCBS),
            vServ:        fmtMoney(vServPrest.vServ),
            vDescIncond:  fmtMoney(vDescCondIncond.vDescIncond),
            vDescCond:    fmtMoney(vDescCondIncond.vDescCond),
            vTotalRet:    fmtMoney(valoresNFSe.vTotalRet),
            vLiq:         fmtMoney(valoresNFSe.vLiq),
            totIbsCbs:    fmtMoney(totIbsCbsNum || undefined),
            vTotNF:       fmtMoney(totCIBS.vTotNF),
            infoCompl:    trunc(infoCompl, 2000),
            canhotNumChave: `${nNFSe} / ${chaveAcesso}`,
            cancelada,
            substituida,
            homologacao:  tpAmbRaw === '2',
        };
    }
}
