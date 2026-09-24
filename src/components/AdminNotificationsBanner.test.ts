import { describe, it, expect, vi } from 'vitest';

// O componente importa o Firebase do app; aqui só as funções puras importam.
vi.mock('../lib/firebase', () => ({ db: {}, app: {}, auth: {} }));

import { ufDeTexto, localDoCadastro, ufDoUsuario, correspondeAoFiltro } from './AdminNotificationsBanner';

describe('ufDeTexto', () => {
  it('aceita sigla e nome do estado, sem acento/maiúscula', () => {
    expect(ufDeTexto('mg')).toBe('MG');
    expect(ufDeTexto('Minas Gerais')).toBe('MG');
    expect(ufDeTexto('São Paulo')).toBe('SP');
    expect(ufDeTexto('mato grosso do sul')).toBe('MS');
    expect(ufDeTexto('Mato Grosso')).toBe('MT');
  });
  it('não inventa UF', () => {
    expect(ufDeTexto('XX')).toBeNull();
    expect(ufDeTexto('Uberaba')).toBeNull();
    expect(ufDeTexto('')).toBeNull();
    expect(ufDeTexto(undefined)).toBeNull();
  });
});

describe('localDoCadastro', () => {
  it('separa os formatos que o app grava', () => {
    expect(localDoCadastro('Uberaba - MG')).toEqual({ cidade: 'uberaba', uf: 'MG' });
    expect(localDoCadastro('Goiânia, GO')).toEqual({ cidade: 'goiania', uf: 'GO' });
    expect(localDoCadastro('Uberaba, Minas Gerais')).toEqual({ cidade: 'uberaba', uf: 'MG' });
    expect(localDoCadastro('Uberaba/MG')).toEqual({ cidade: 'uberaba', uf: 'MG' });
    expect(localDoCadastro('Uberaba-MG')).toEqual({ cidade: 'uberaba', uf: 'MG' });
    expect(localDoCadastro('Ji-Paraná - RO')).toEqual({ cidade: 'ji-parana', uf: 'RO' });
    expect(localDoCadastro('Uberaba - MG, Brasil')).toEqual({ cidade: 'uberaba', uf: 'MG' });
  });
  it('não quebra cidade com hífen nem adivinha UF', () => {
    expect(localDoCadastro('Ji-Paraná')).toEqual({ cidade: 'ji-parana', uf: null });
    expect(localDoCadastro('Embu-Guaçu')).toEqual({ cidade: 'embu-guacu', uf: null });
    expect(localDoCadastro('Uberaba')).toEqual({ cidade: 'uberaba', uf: null });
    expect(localDoCadastro('Vila Brasil')).toEqual({ cidade: 'vila brasil', uf: null });
    expect(localDoCadastro(undefined)).toEqual({ cidade: '', uf: null });
  });
});

describe('correspondeAoFiltro', () => {
  const uberaba = { city: 'Uberaba - MG', birthday: '03-15' };
  it('UF tirada da cidade (region nunca é gravado)', () => {
    expect(ufDoUsuario(uberaba)).toBe('MG');
    expect(correspondeAoFiltro(uberaba, { region: 'MG' })).toBe(true);
    expect(correspondeAoFiltro(uberaba, { region: 'minas gerais' })).toBe(true);
    expect(correspondeAoFiltro(uberaba, { region: 'SP' })).toBe(false);
    expect(correspondeAoFiltro({ city: 'Uberaba' }, { region: 'MG' })).toBe(false);
  });
  it('cidade casa sem a UF e sem acento', () => {
    expect(correspondeAoFiltro(uberaba, { city: 'uberaba' })).toBe(true);
    expect(correspondeAoFiltro({ city: 'Goiânia, GO' }, { city: 'Goiania' })).toBe(true);
    expect(correspondeAoFiltro(uberaba, { city: 'Uberaba - SP' })).toBe(false);
    expect(correspondeAoFiltro(uberaba, { city: 'Uberlândia' })).toBe(false);
  });
  it('mês de aniversário', () => {
    expect(correspondeAoFiltro(uberaba, { birthdayMonth: 3 })).toBe(true);
    expect(correspondeAoFiltro(uberaba, { birthdayMonth: 4 })).toBe(false);
    expect(correspondeAoFiltro({ city: 'X' }, { birthdayMonth: 3 })).toBe(false);
  });
  it('sem filtro não alcança ninguém; filtro vazio alcança todos', () => {
    expect(correspondeAoFiltro(uberaba, undefined)).toBe(false);
    expect(correspondeAoFiltro(uberaba, {})).toBe(true);
  });
});
