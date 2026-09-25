import { describe, it, expect } from 'vitest';
import {
  validarCnpj, validarDadosCotacao, diferencas, motivoParaNaoAlterar, motivoParaNaoExcluir, motivoParaNaoPublicar, avisoAnomalia, fonteVerificada,
  TERMO_FONTE_VERSAO, EmpresaFonte, UsuarioFonte, DadosCotacaoEntrada,
} from './fontesCotacao';

const base: DadosCotacaoEntrada = {
  produtoId: 'p1', localizacaoId: 'l1', unidade: 'R$/@', precoVista: 300, precoPrazo: 310, prazoDias: 30, fobCif: 'FOB', inspecao: 'SIF',
};
const empresa: EmpresaFonte = {
  id: 'A', razaoSocial: 'A Ltda', nomeFantasia: 'Frig A', cnpj: '11222333000181', cnpjValido: true, estado: 'BA', cidade: 'Feira',
  tipo: 'FRIGORIFICO', produtosAutorizados: ['p1'], pracasAutorizadas: ['l1'], status: 'VERIFIED',
  responsavel: { nome: 'Ana', email: 'ana@a.com' }, criadoPorUid: 'adm', criadoEm: '2026-01-01T00:00:00.000Z',
};
const usuario: UsuarioFonte = {
  uid: 'u1', empresaId: 'A', papel: 'SOURCE_USER', ativo: true, email: 'u1@a.com', nome: 'U1', termoVersao: TERMO_FONTE_VERSAO, criadoEm: 'x',
};
const cot = { criadoPorUid: 'u1', empresaId: 'A', produtoId: 'p1', localizacaoId: 'l1' };

describe('validarCnpj', () => {
  it('aceita CNPJ válido com ou sem máscara', () => {
    expect(validarCnpj('11.222.333/0001-81')).toBe(true);
    expect(validarCnpj('11222333000181')).toBe(true);
  });
  it('recusa dígito verificador errado, tamanho errado e repetidos', () => {
    expect(validarCnpj('11.222.333/0001-82')).toBe(false);
    expect(validarCnpj('1122233300018')).toBe(false);
    expect(validarCnpj('00000000000000')).toBe(false);
    expect(validarCnpj('')).toBe(false);
  });
});

describe('validarDadosCotacao', () => {
  it('aceita os dois preços juntos, ou só um', () => {
    expect(validarDadosCotacao(base)).toEqual([]);
    expect(validarDadosCotacao({ ...base, precoPrazo: null, prazoDias: null })).toEqual([]);
    expect(validarDadosCotacao({ ...base, precoVista: null })).toEqual([]);
  });
  it('exige ao menos um preço, prazo em dias junto do preço a prazo, e valores positivos', () => {
    expect(validarDadosCotacao({ ...base, precoVista: null, precoPrazo: null, prazoDias: null }).join(' ')).toMatch(/Informe o preço/);
    expect(validarDadosCotacao({ ...base, prazoDias: null }).join(' ')).toMatch(/prazo do preço a prazo/);
    expect(validarDadosCotacao({ ...base, precoPrazo: null }).join(' ')).toMatch(/só vale junto/);
    expect(validarDadosCotacao({ ...base, precoVista: -1 }).join(' ')).toMatch(/à vista inválido/);
    expect(validarDadosCotacao({ ...base, precoVista: Number.NaN }).length).toBeGreaterThan(0);
    expect(validarDadosCotacao({ ...base, fobCif: 'XYZ' as any }).length).toBeGreaterThan(0);
  });
});

describe('diferencas', () => {
  it('só lista os campos editáveis que mudaram', () => {
    expect(diferencas(base, { ...base, precoPrazo: 320 })).toEqual([{ campo: 'precoPrazo', antes: 310, depois: 320 }]);
    expect(diferencas(base, { ...base, produtoId: 'outro' })).toEqual([]);
    expect(diferencas(base, { ...base, precoPrazo: null, prazoDias: null })).toEqual([
      { campo: 'precoPrazo', antes: 310, depois: null }, { campo: 'prazoDias', antes: 30, depois: null },
    ]);
  });
});

describe('permissões', () => {
  const ctx = { uid: 'u1', ehAdmin: false, usuario, empresa };
  it('autor da mesma empresa pode; outra empresa não; colega comum não; gerente sim; admin sempre', () => {
    expect(motivoParaNaoAlterar(ctx, cot)).toBeNull();
    expect(motivoParaNaoAlterar(ctx, { ...cot, empresaId: 'B' })).toMatch(/outra empresa/);
    expect(motivoParaNaoAlterar({ ...ctx, uid: 'u2', usuario: { ...usuario, uid: 'u2' } }, cot)).toMatch(/que você criou/);
    expect(motivoParaNaoAlterar({ ...ctx, uid: 'u2', usuario: { ...usuario, uid: 'u2', papel: 'SOURCE_MANAGER' } }, cot)).toBeNull();
    expect(motivoParaNaoAlterar({ uid: 'adm', ehAdmin: true, usuario: null, empresa: null }, cot)).toBeNull();
  });
  it('empresa suspensa, sem termo, produto ou praça fora da lista: recusa', () => {
    expect(motivoParaNaoAlterar({ ...ctx, empresa: { ...empresa, status: 'SUSPENDED' } }, cot)).toMatch(/não está autorizada/);
    expect(motivoParaNaoPublicar({ ...ctx, usuario: { ...usuario, termoVersao: undefined } }, 'p1', 'l1')).toMatch(/Termo/);
    expect(motivoParaNaoPublicar(ctx, 'p2', 'l1')).toMatch(/Produto não autorizado/);
    expect(motivoParaNaoPublicar(ctx, 'p1', 'l2')).toMatch(/Praça não autorizada/);
    expect(motivoParaNaoPublicar({ ...ctx, usuario: { ...usuario, ativo: false } }, 'p1', 'l1')).toMatch(/não está ativo/);
  });
});

describe('motivoParaNaoExcluir', () => {
  const ctx = { uid: 'u1', ehAdmin: false, usuario, empresa };
  it('autor exclui mesmo com empresa suspensa, produto desautorizado ou termo antigo', () => {
    expect(motivoParaNaoExcluir({ ...ctx, empresa: { ...empresa, status: 'SUSPENDED', produtosAutorizados: [] } }, cot)).toBeNull();
    expect(motivoParaNaoExcluir({ ...ctx, usuario: { ...usuario, termoVersao: 'antigo' } }, cot)).toBeNull();
    // ...o que para ALTERAR seria recusado:
    expect(motivoParaNaoAlterar({ ...ctx, empresa: { ...empresa, status: 'SUSPENDED' } }, cot)).not.toBeNull();
  });
  it('gerente da mesma empresa exclui; colega comum, outra empresa e vínculo inativo não', () => {
    expect(motivoParaNaoExcluir({ ...ctx, uid: 'u2', usuario: { ...usuario, uid: 'u2', papel: 'SOURCE_MANAGER' } }, cot)).toBeNull();
    expect(motivoParaNaoExcluir({ ...ctx, uid: 'u2', usuario: { ...usuario, uid: 'u2' } }, cot)).toMatch(/que você criou/);
    expect(motivoParaNaoExcluir(ctx, { ...cot, empresaId: 'B' })).toMatch(/outra empresa/);
    expect(motivoParaNaoExcluir({ ...ctx, usuario: { ...usuario, ativo: false } }, cot)).toMatch(/não está ativo/);
    expect(motivoParaNaoExcluir({ ...ctx, usuario: null }, cot)).toMatch(/não está ativo/);
    expect(motivoParaNaoExcluir({ uid: 'adm', ehAdmin: true, usuario: null, empresa: null }, cot)).toBeNull();
  });
});

describe('avisoAnomalia', () => {
  const rec = [{ precoVista: 300, precoPrazo: 310 }, { precoVista: 305, precoPrazo: 312 }, { precoVista: 298, precoPrazo: null }];
  it('avisa quando foge mais de 25% da mediana, separando à vista e a prazo', () => {
    expect(avisoAnomalia({ precoVista: 450, precoPrazo: null }, rec)).toMatch(/preço à vista está significativamente acima/);
    expect(avisoAnomalia({ precoVista: null, precoPrazo: 3100 }, rec)).toBeNull(); // só 2 valores a prazo
    expect(avisoAnomalia({ precoVista: 302, precoPrazo: null }, rec)).toBeNull();
  });
  it('só compara a mesma unidade e, a prazo, o mesmo prazo em dias', () => {
    const mistas = [
      { precoVista: 300, precoPrazo: 310, unidade: 'R$/@', prazoDias: 30 },
      { precoVista: 305, precoPrazo: 312, unidade: 'R$/@', prazoDias: 30 },
      { precoVista: 298, precoPrazo: 309, unidade: 'R$/@', prazoDias: 30 },
      { precoVista: 20, precoPrazo: 21, unidade: 'R$/kg', prazoDias: 30 },
      { precoVista: 21, precoPrazo: 22, unidade: 'R$/kg', prazoDias: 30 },
      { precoVista: 20.5, precoPrazo: 21.5, unidade: 'R$/kg', prazoDias: 30 },
    ];
    // 20,80 R$/kg é normal para kg; sem o filtro a mediana misturada (~160) acusaria.
    expect(avisoAnomalia({ precoVista: 20.8, precoPrazo: null, unidade: 'R$/kg' }, mistas)).toBeNull();
    expect(avisoAnomalia({ precoVista: 450, precoPrazo: null, unidade: 'R$/@' }, mistas)).toMatch(/acima/);
    // Prazo de 60 dias não se compara com os de 30: só há 0 valores comparáveis.
    expect(avisoAnomalia({ precoVista: null, precoPrazo: 900, unidade: 'R$/@', prazoDias: 60 }, mistas)).toBeNull();
    expect(avisoAnomalia({ precoVista: null, precoPrazo: 900, unidade: 'R$/@', prazoDias: 30 }, mistas)).toMatch(/preço a prazo/);
  });
  it('com menos de 3 cotações recentes não avisa', () => {
    expect(avisoAnomalia({ precoVista: 9999, precoPrazo: null }, rec.slice(0, 2))).toBeNull();
  });
});

describe('fonteVerificada', () => {
  it('exige VERIFIED, CNPJ válido, responsável e alguém com termo', () => {
    expect(fonteVerificada(empresa, true)).toBe(true);
    expect(fonteVerificada(empresa, false)).toBe(false);
    expect(fonteVerificada({ ...empresa, cnpjValido: false }, true)).toBe(false);
    expect(fonteVerificada({ ...empresa, status: 'PENDING' }, true)).toBe(false);
  });
});
