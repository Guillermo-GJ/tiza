// Única puerta al servidor. Para llevar la app a otro servidor solo cambia este archivo.
export class ErrorApi extends Error {
  constructor(codigo, motivo) { super(motivo); this.codigo = codigo; }
}

async function pedir(metodo, ruta, cuerpo, extra) {
  const crudo = cuerpo instanceof Blob;
  let r;
  try {
    r = await fetch(ruta, {
      method: metodo, ...extra,
      headers: cuerpo && !crudo ? { 'Content-Type': 'application/json' } : undefined,
      body: cuerpo && !crudo ? JSON.stringify(cuerpo) : cuerpo,
    });
  } catch { throw new ErrorApi(0, 'sin conexión'); }
  const o = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErrorApi(r.status, o.error || r.statusText);
  return o;
}

const P = '/api/pizarras';
export const api = {
  listar: () => pedir('GET', P),
  papelera: () => pedir('GET', '/api/papelera'),
  crear: (nombre, carpeta, contenido) => pedir('POST', P, { nombre, carpeta, contenido }),
  leer: id => pedir('GET', `${P}/${id}`),
  guardar: (id, cambio) => pedir('PUT', `${P}/${id}`, cambio),
  cambiar: (id, cambios) => pedir('PATCH', `${P}/${id}`, cambios),
  duplicar: id => pedir('POST', `${P}/${id}/duplicar`),
  borrar: id => pedir('DELETE', `${P}/${id}`),
  restaurar: id => pedir('POST', `/api/papelera/${id}/restaurar`),
  miniatura: (id, blob) => pedir('PUT', `${P}/${id}/miniatura`, blob),
  subirImagen: async blob => (await pedir('POST', '/api/imagenes', blob)).id,
  ajustes: () => pedir('GET', '/api/ajustes'),
  guardarAjustes: a => pedir('PUT', '/api/ajustes', a),
};
export const urlImagen = a => `/imagenes/${a}`;
export const urlMiniatura = m => `${P}/${m.id}/miniatura?v=${m.miniatura}`;
