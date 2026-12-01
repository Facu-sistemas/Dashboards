import { describe, expect, it } from 'vitest';
import { detectarTipoCv, extensionCvPermitida, pareceBot, validarPostulacion } from './postulaciones';

const base = {
  nombre: ' Juan ',
  apellido: 'Pérez',
  telefono: '3564 445900',
  email: 'Juan@Mail.com',
  localidad: 'San Francisco',
  area: 'Tapicería',
  experiencia: '',
  consentimiento: 'si',
};

describe('validarPostulacion', () => {
  it('acepta un formulario completo y normaliza', () => {
    const r = validarPostulacion(base);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.datos.nombre).toBe('Juan');
      expect(r.datos.email).toBe('juan@mail.com');
      expect(r.datos.experiencia).toBeNull();
    }
  });

  it('el email es opcional', () => {
    const r = validarPostulacion({ ...base, email: '' });
    expect(r.ok && r.datos.email).toBeNull();
  });

  it('rechaza área inexistente, teléfono corto y sin consentimiento', () => {
    const r = validarPostulacion({ ...base, area: 'Gerencia', telefono: '123', consentimiento: undefined });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errores).sort()).toEqual(['area', 'consentimiento', 'telefono']);
  });

  it('rechaza un email mal escrito', () => {
    const r = validarPostulacion({ ...base, email: 'juan@' });
    expect(r.ok).toBe(false);
  });
});

describe('detectarTipoCv', () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0]);
  it('reconoce PDF, JPG y PNG por la firma', () => {
    expect(detectarTipoCv(bytes(0x25, 0x50, 0x44, 0x46), 'cv.pdf')).toBe('pdf');
    expect(detectarTipoCv(bytes(0xff, 0xd8, 0xff), 'foto.jpg')).toBe('jpg');
    expect(detectarTipoCv(bytes(0x89, 0x50, 0x4e, 0x47), 'foto.png')).toBe('png');
  });
  it('Word solo con la extensión que corresponde', () => {
    expect(detectarTipoCv(bytes(0x50, 0x4b, 0x03, 0x04), 'cv.docx')).toBe('docx');
    expect(detectarTipoCv(bytes(0x50, 0x4b, 0x03, 0x04), 'cosa.zip')).toBeNull();
  });
  it('rechaza un ejecutable con extensión .pdf', () => {
    expect(detectarTipoCv(bytes(0x4d, 0x5a), 'cv.pdf')).toBeNull();
  });
});

describe('pareceBot', () => {
  it('campo trampa lleno', () => expect(pareceBot({ sitio_web: 'http://x' }, 10_000)).toBe(true));
  it('enviado en menos de 3 s', () => expect(pareceBot({ t: '9000' }, 10_000)).toBe(true));
  it('persona normal', () => expect(pareceBot({ t: '1000' }, 60_000)).toBe(false));
  it('sin JS (sin marca de tiempo) no se descarta', () => expect(pareceBot({}, 60_000)).toBe(false));
});

describe('extensionCvPermitida', () => {
  it('acepta las extensiones de CV, jpeg como jpg', () => {
    expect(extensionCvPermitida('Mi CV.PDF')).toBe('pdf');
    expect(extensionCvPermitida('foto.jpeg')).toBe('jpg');
    expect(extensionCvPermitida('cv.docx')).toBe('docx');
  });
  it('rechaza el resto', () => {
    expect(extensionCvPermitida('cv.exe')).toBeNull();
    expect(extensionCvPermitida('sin-extension')).toBeNull();
  });
});
