import { describe, expect, it } from 'vitest';
import { detectarTipoCv, extensionCvPermitida, limpiarLinea, limpiarNombreArchivo, limpiarTextoLargo, pareceBot, validarPostulacion } from './postulaciones';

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

describe('intentos de inyección', () => {
  it('rechaza HTML o script en nombre, apellido y ciudad', () => {
    const r = validarPostulacion({ ...base, nombre: '<script>alert(1)</script>', apellido: '"><img src=x onerror=alert(1)>', localidad: "'; drop table x; --" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errores).sort()).toEqual(['apellido', 'localidad', 'nombre']);
  });

  it('acepta nombres reales con tildes, ñ, apóstrofo y guion', () => {
    const r = validarPostulacion({ ...base, nombre: 'José María', apellido: "Núñez-D'Angelo", localidad: 'Villa María' });
    expect(r.ok).toBe(true);
  });

  it('acepta ciudades con números', () => {
    expect(validarPostulacion({ ...base, localidad: '25 de Mayo' }).ok).toBe(true);
  });

  it('rechaza letras o símbolos en el teléfono', () => {
    expect(validarPostulacion({ ...base, telefono: '3564 445900; DROP' }).ok).toBe(false);
    expect(validarPostulacion({ ...base, telefono: '+54 (3564) 445-900' }).ok).toBe(true);
  });

  it('rechaza emails con comillas, espacios o encabezados', () => {
    expect(validarPostulacion({ ...base, email: 'a"b@x.com' }).ok).toBe(false);
    expect(validarPostulacion({ ...base, email: 'a@x.com\nBcc: otro@x.com' }).ok).toBe(false);
    expect(validarPostulacion({ ...base, email: 'nombre.apellido+cv@mail.com.ar' }).ok).toBe(true);
  });

  it('ignora valores que no son texto (objetos, listas, números)', () => {
    const r = validarPostulacion({ ...base, nombre: { $ne: null }, area: ['Tapicería'] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errores).sort()).toEqual(['area', 'nombre']);
  });

  it('saca caracteres de control e invisibles', () => {
    expect(limpiarLinea('Ju\u0000an\u200B \u202EPérez', 80)).toBe('Juan Pérez');
    expect(limpiarTextoLargo('Línea 1\r\n\r\n\r\n\r\nLínea\u0007 2', 2000)).toBe('Línea 1\n\nLínea 2');
  });

  it('respeta los largos máximos', () => {
    expect(limpiarTextoLargo('x'.repeat(5000), 2000)).toHaveLength(2000);
  });

  it('el nombre del archivo no trae rutas ni caracteres raros', () => {
    expect(limpiarNombreArchivo(String.raw`C:\Users\yo\Mi CV.pdf`)).toBe('Mi CV.pdf');
    expect(limpiarNombreArchivo('../../etc/passwd')).toBe('passwd');
    expect(limpiarNombreArchivo('<img src=x onerror=alert(1)>.pdf')).toBe('img srcx onerroralert(1).pdf');
    expect(limpiarNombreArchivo('')).toBeNull();
  });

  it('ya no acepta Word 97-2003 (.doc), que puede traer macros', () => {
    expect(extensionCvPermitida('cv.doc')).toBeNull();
    expect(detectarTipoCv(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0]), 'cv.doc')).toBeNull();
  });
});
