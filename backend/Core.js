/**
 * Tesorería · Iglesia Bautista El Redentor
 * ------------------------------------------------------------------
 * Lógica de negocio COMPARTIDA.
 *  - En producción se ejecuta dentro de Google Apps Script (Api.js).
 *  - En el modo demo se ejecuta en el navegador (js/demo.js).
 * Así ambas versiones se comportan exactamente igual.
 *
 * No usa APIs propias de ninguno de los dos entornos: todo lo externo
 * (almacenamiento, archivos, criptografía, fecha) llega en `env`.
 */
var TesoCore = (function () {
  'use strict';

  // ---------------------------------------------------------------
  // Esquema de datos (cada tabla = una hoja del Excel/Google Sheet)
  // ---------------------------------------------------------------
  var TABLES = {
    Usuarios: ['id', 'nombre', 'usuario', 'rol', 'ministerioId', 'email', 'activo', 'debeCambiarPass', 'salt', 'hash', 'creadoEn', 'sesionDesde', 'grupoId', 'ministerioIds', 'email2'],
    Ministerios: ['id', 'nombre', 'color', 'icono', 'itemMensual', 'activo', 'creadoEn', 'presupuestoMensual', 'actividades', 'porMatrimonio'],
    MovimientosGenerales: ['id', 'fecha', 'mes', 'tipo', 'categoria', 'descripcion', 'monto', 'medio', 'archivoId', 'ministerioId', 'origen', 'refId', 'creadoPor', 'creadoEn', 'actualizadoEn', 'actualizadoPor', 'grupo', 'actividadId'],
    MovimientosMinisterios: ['id', 'ministerioId', 'fecha', 'mes', 'tipo', 'categoria', 'descripcion', 'monto', 'archivoId', 'origen', 'refId', 'creadoPor', 'creadoEn', 'actualizadoEn', 'actualizadoPor', 'actividadId'],
    Rendiciones: ['id', 'ministerioId', 'mes', 'estado', 'comentarioLider', 'fechaEnvio', 'comentarioTesorero', 'fechaRevision', 'revisadoPor'],
    Transferencias: ['id', 'ministerioId', 'mes', 'monto', 'fecha', 'movGeneralId', 'movMinisterioId', 'creadoPor', 'creadoEn'],
    Config: ['id', 'valor'],
    Miembros: ['id', 'nombre', 'estado', 'fechaNacimiento', 'celular', 'email', 'domicilio', 'notas', 'creadoEn', 'actualizadoEn', 'actualizadoPor', 'conyugeId', 'fechaBaja', 'habilitadoDiezmo', 'fechaIngreso', 'estadoCivil', 'trasladoA', 'rut', 'habilitadoDesde', 'terceraEdad', 'aniosInactivo', 'celularPor', 'celularEn', 'celularRevisar', 'diezmoSeparado'],
    Diezmos: ['id', 'miembroId', 'fecha', 'mes', 'monto', 'medio', 'notas', 'creadoPor', 'creadoEn', 'actualizadoEn', 'actualizadoPor', 'movGeneralId', 'conyugeId', 'refId', 'archivoId', 'especial'],
    // Listado propio de un ministerio (p. ej. jóvenes): pueden o no ser miembros de la iglesia
    // En un ministerio "por matrimonio" (p. ej. Familia) cada integrante es un matrimonio: miembroId2 / nombre2 = su cónyuge
    Integrantes: ['id', 'ministerioId', 'nombre', 'celular', 'email', 'fechaNacimiento', 'miembroId', 'notas', 'activo', 'creadoEn', 'actualizadoEn', 'actualizadoPor', 'miembroId2', 'nombre2'],
    // Actividades con cuota de un ministerio (o de la tesorería general si ministerioId está vacío) y sus inscritos.
    // En las de la tesorería general los inscritos son miembros (miembroId); en las de un ministerio, integrantes.
    Actividades: ['id', 'ministerioId', 'nombre', 'fecha', 'cuota', 'descripcion', 'estado', 'creadoPor', 'creadoEn', 'actualizadoEn', 'actualizadoPor', 'cuotaNinos', 'ninosDistinta', 'fechaFin', 'partes'],
    Inscripciones: ['id', 'actividadId', 'integranteId', 'pagoMonto', 'fechaPago', 'movId', 'creadoEn', 'actualizadoEn', 'actualizadoPor', 'miembroId', 'nombre', 'nino', 'cargoDe', 'sinPartes', 'cargasAdultos', 'cargasNinos'],
    // Asistencia: una fila por reunión (culto, escuela dominical u otra actividad) con los presentes
    // en una sola celda: "m:<miembro>,i:<integrante>,v:<visita>"
    Asistencias: ['id', 'fecha', 'actividad', 'notas', 'presentes', 'creadoPor', 'creadoEn', 'actualizadoEn', 'actualizadoPor'],
    // Asistencia de las reuniones de un ministerio (p. ej. Jóvenes) con los integrantes de su listado
    AsistenciasMinisterios: ['id', 'ministerioId', 'fecha', 'actividad', 'notas', 'presentes', 'creadoPor', 'creadoEn', 'actualizadoEn', 'actualizadoPor'],
    Visitas: ['id', 'nombre', 'celular', 'notas', 'activo', 'creadoEn', 'actualizadoEn', 'actualizadoPor'],
    // Discipulados en hogares: grupos por sector, sus personas (miembros enlazados, no miembros y visitas) y asistencias
    GruposHogar: ['id', 'nombre', 'sector', 'encargado', 'dia', 'notas', 'activo', 'creadoEn', 'actualizadoEn', 'actualizadoPor', 'lideres'],
    PersonasHogar: ['id', 'grupoId', 'tipo', 'miembroId', 'nombre', 'celular', 'notas', 'activo', 'creadoEn', 'actualizadoEn', 'actualizadoPor'],
    AsistenciasHogar: ['id', 'grupoId', 'fecha', 'actividad', 'notas', 'presentes', 'creadoPor', 'creadoEn', 'actualizadoEn', 'actualizadoPor'],
    // Ofrenda pro templo: hermanos que se comprometieron a ofrendar un monto mensual (para pagar el préstamo de la
    // ampliación del templo) y lo que entrega cada uno, mes a mes. activo: true = vigente (false = terminó su compromiso)
    // nombre: quien no es miembro de la iglesia (sin ficha); entonces miembroId queda vacío
    CompromisosTemplo: ['id', 'miembroId', 'conyugeId', 'monto', 'desde', 'hasta', 'notas', 'activo', 'creadoPor', 'creadoEn', 'actualizadoEn', 'actualizadoPor', 'nombre'],
    AportesTemplo: ['id', 'compromisoId', 'miembroId', 'conyugeId', 'mes', 'fecha', 'monto', 'medio', 'notas', 'movGeneralId', 'creadoPor', 'creadoEn', 'actualizadoEn', 'actualizadoPor']
  };
  var NUMERIC = { monto: 1, itemMensual: 1, presupuestoMensual: 1, cuota: 1, pagoMonto: 1, cuotaNinos: 1, cargasAdultos: 1, cargasNinos: 1 };
  var BOOL = { activo: 1, debeCambiarPass: 1 };

  // Tipos de gasto/ingreso de la tesorería general: cada grupo reúne varias categorías
  var GRUPOS = {
    // Gastos: los ministerios e ítems del presupuesto de la iglesia (planilla "presupuesto Iglesia 2026")
    gasto: [
      ['Administración', ['Sueldo pastor', 'Aguinaldo y gratificación pastor', 'Conferencias pastorales', 'Calefacción casa pastoral', 'Bono teléfono pastor', 'Imposiciones pastor', 'Indemnización pastor',
        'Contribuciones', 'Gastos de oficina y correspondencia', 'Útiles de aseo', 'Luz iglesia', 'Agua iglesia', 'Calefacción iglesia', 'Mantención de propiedad', 'Internet', 'Zoom', 'Imprevistos',
        'Aporte guardatemplo', 'Bono luz y agua guardatemplo', 'Aguinaldo y vacaciones guardatemplo',
        'Aporte Convención', 'Aporte Asociación', 'Mensajero Convención', 'Mensajero Asociación', 'Gastos de representación', 'Aporte seminario', 'Gastos bancarios']],
      ['Evangelismo', ['Campañas y actividades especiales']],
      ['Misiones', ['Arriendo misión Purén', 'Imposiciones misionero Purén', 'Misioneros Purén', 'Viajes misión Purén', 'Aporte misioneros', 'Aguinaldo y finiquito misioneros',
        'Misión Pitraco', 'Misión Llancopilli', 'Boyeco', 'Pedro de Valdivia', 'Conoco', 'Trumpulo', 'Escuela bíblica de vacaciones', 'Mantención furgón']],
      ['Enseñanza', ['Ministerio infantil', 'Literatura escuela dominical', 'Preadolescentes', 'Adolescentes', 'Capacitación general', 'Unión de jóvenes', 'Aporte alumnos ITB', 'Publicidad', 'Matrimonios', 'Damas', 'Unión femenil']],
      ['Adoración', ['Cena del Señor', 'Reparación de instrumentos', 'Programa de Navidad']],
      ['Servicio', ['Coronas de caridad', 'Ornato templo', 'Acción social', 'Hogar de Niñas', 'Hogar de Ancianas Freire', 'Break dominical']],
      ['Compañerismo o comunión', ['Regalos de Navidad', 'Paseo iglesia', 'Celebraciones', 'Reconocimientos', 'Cocina y reuniones', 'Refrigerio sesiones']],
      ['Inversiones', ['Cuota préstamo templo', 'Equipamiento']],
      ['Asignación a ministerios', ['Asignación ministerios']],
      ['Otros gastos', ['Otros gastos']]
    ],
    ingreso: [
      ['Diezmos y ofrendas', ['Diezmos', 'Diezmos especiales', 'Ofrendas', 'Ofrenda misionera', 'Ofrenda pro-templo']],
      ['Ofrendas especiales', ['Ofrendas solidarias', 'Donaciones']],
      ['Otros ingresos', ['Actividades', 'Reintegros', 'Otros ingresos']]
    ]
  };
  var SIN_GRUPO = 'Sin clasificar';
  // El presupuesto mensual de cada categoría de gasto se guarda en Config ("presupuestoCategorias"), no en el código
  // (son montos de la iglesia). Solo informa cómo va cada tipo: el límite de gasto sigue siendo el presupuesto general.
  function aplanar(lista) { return lista.reduce(function (a, g) { return a.concat(g[1]); }, []); }
  function grupoDe(tipo, categoria) {
    var lista = GRUPOS[tipo] || [];
    if (tipo === 'gasto' && categoria === CUOTA_GENERAL) return 'Otros gastos'; // actividad que cerró con saldo en contra
    for (var i = 0; i < lista.length; i++) if (lista[i][1].indexOf(categoria) >= 0) return lista[i][0];
    // categoría antigua de gasto (antes de los tipos del presupuesto): se agrupa como su equivalente nueva
    if (tipo === 'gasto' && CAT_ANTIGUA[categoria]) {
      var nueva = categoriaGastoNueva(categoria, '');
      for (var j = 0; j < lista.length; j++) if (lista[j][1].indexOf(nueva) >= 0) return lista[j][0];
    }
    return SIN_GRUPO;
  }
  // Categoría antigua de gasto → su equivalente en los tipos del presupuesto. Si la descripción lo precisa
  // (p. ej. "Misión Pitraco" dentro de "Misiones"), se usa la más específica.
  var CAT_ANTIGUA = {
    'Sueldo pastoral': 1, 'Imposiciones y previsión': 1, 'Asignación familiar': 1, 'Fondo de indemnización': 1, 'Guardatemplo': 1, 'Aguinaldos y bonos': 1,
    'Luz': 1, 'Agua': 1, 'Gas': 1, 'Internet y teléfono': 1, 'Arriendo': 1, 'Aseo y limpieza': 1, 'Mantención templo': 1, 'Equipamiento y mobiliario': 1,
    'Mantención vehículo': 1, 'Combustible': 1, 'Seguro y permisos vehículo': 1, 'Aportes a la denominación': 1, 'Aportes a instituciones': 1,
    'Escuela dominical': 1, 'Misiones': 1, 'Ayuda social': 1, 'Ofrendas solidarias': 1, 'Condolencias': 1, 'Reuniones y directorio': 1,
    'Eventos y celebraciones': 1, 'Gastos varios': 1
  };
  function categoriaGastoNueva(cat, desc) {
    var t = String(desc || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    var si = function (re) { return re.test(t); };
    switch (cat) {
      case 'Sueldo pastoral': case 'Asignación familiar': return 'Sueldo pastor';
      case 'Imposiciones y previsión': return si(/MISION|PUREN/) ? 'Imposiciones misionero Purén' : 'Imposiciones pastor';
      case 'Fondo de indemnización': return 'Indemnización pastor';
      case 'Guardatemplo': return si(/AGUINALDO|VACACION/) ? 'Aguinaldo y vacaciones guardatemplo' : si(/BONO|LUZ|AGUA/) ? 'Bono luz y agua guardatemplo' : 'Aporte guardatemplo';
      case 'Aguinaldos y bonos': return si(/GUARDA|GURDA/) ? 'Aguinaldo y vacaciones guardatemplo' : si(/TELEF|CELULAR/) ? 'Bono teléfono pastor' : si(/MISION/) ? 'Aguinaldo y finiquito misioneros' : 'Aguinaldo y gratificación pastor';
      case 'Luz': return 'Luz iglesia';
      case 'Agua': return 'Agua iglesia';
      case 'Gas': return si(/CASA PASTORAL|PASTOR/) ? 'Calefacción casa pastoral' : 'Calefacción iglesia';
      case 'Internet y teléfono': return si(/ZOOM/) ? 'Zoom' : si(/BONO|CELULAR/) ? 'Bono teléfono pastor' : 'Internet';
      case 'Arriendo': return si(/PUREN|MISION/) ? 'Arriendo misión Purén' : 'Mantención de propiedad';
      case 'Aseo y limpieza': return 'Útiles de aseo';
      case 'Mantención templo': return si(/ORNATO|FLORES/) ? 'Ornato templo' : si(/INSTRUMENT|GUITARRA|PIANO|TECLADO|BATERIA/) ? 'Reparación de instrumentos' : 'Mantención de propiedad';
      case 'Equipamiento y mobiliario': return si(/INSTRUMENT|GUITARRA|PIANO|TECLADO|BATERIA/) ? 'Reparación de instrumentos' : 'Equipamiento';
      case 'Mantención vehículo': case 'Combustible': case 'Seguro y permisos vehículo': return 'Mantención furgón';
      case 'Aportes a la denominación':
        if (si(/SEMINARIO|ITB/)) return 'Aporte seminario';
        // UNIBA = Asociación; UBACH (plan cooperativo) = Convención
        if (si(/MENSAJERO/)) return si(/ASOCIACI|URPAB|UNIBA/) ? 'Mensajero Asociación' : 'Mensajero Convención';
        return si(/ASOCIACI|URPAB|UNIBA/) ? 'Aporte Asociación' : 'Aporte Convención';
      // Fundación Divino Refugio = Hogar de Ancianas Freire; Hogar Bautista y Fundación para Amar = Hogar de Niñas
      case 'Aportes a instituciones': return si(/DIVINO REFUGIO|ANCIAN|FREIRE/) ? 'Hogar de Ancianas Freire' : si(/HOGAR BAUTISTA|PARA AMAR|NINA/) ? 'Hogar de Niñas' : 'Acción social';
      case 'Escuela dominical': return si(/INFANTIL/) ? 'Ministerio infantil' : 'Literatura escuela dominical';
      case 'Misiones':
        if (si(/PUREN/)) return si(/ARRIENDO/) ? 'Arriendo misión Purén' : si(/VIAJE|PASAJE/) ? 'Viajes misión Purén' : si(/IMPOS/) ? 'Imposiciones misionero Purén' : 'Misioneros Purén';
        if (si(/PITRACO/)) return 'Misión Pitraco';
        if (si(/LLANCOPILLI/)) return 'Misión Llancopilli';
        if (si(/BOYECO/)) return 'Boyeco';
        if (si(/VALDIVIA/)) return 'Pedro de Valdivia';
        if (si(/CONOCO/)) return 'Conoco';
        if (si(/TRUMPULO/)) return 'Trumpulo';
        if (si(/FURGON/)) return 'Mantención furgón';
        if (si(/ESCUELA BIBLICA/)) return 'Escuela bíblica de vacaciones';
        if (si(/AGUINALDO|FINIQUITO/)) return 'Aguinaldo y finiquito misioneros';
        return 'Aporte misioneros';
      case 'Ayuda social': case 'Ofrendas solidarias': return si(/CORONA|DEFUNCION|FUNERAL/) ? 'Coronas de caridad' : 'Acción social';
      case 'Condolencias': return 'Coronas de caridad';
      case 'Reuniones y directorio': return si(/SESION|REFRIGERIO|DIRECTORIO/) ? 'Refrigerio sesiones' : 'Cocina y reuniones';
      case 'Eventos y celebraciones':
        if (si(/CENA DEL SENOR/)) return 'Cena del Señor';
        if (si(/NAVIDAD/)) return si(/REGALO/) ? 'Regalos de Navidad' : 'Programa de Navidad';
        if (si(/PASEO/)) return 'Paseo iglesia';
        if (si(/ESCUELA BIBLICA/)) return 'Escuela bíblica de vacaciones';
        if (si(/BREAK/)) return 'Break dominical';
        if (si(/RECONOCIMIENTO|LLAVERO|GRADUACION/)) return 'Reconocimientos';
        if (si(/EVANGELI|CAMPANA/)) return 'Campañas y actividades especiales';
        return 'Celebraciones';
      case 'Gastos varios': return 'Otros gastos';
    }
    return cat;
  }

  var CATEGORIAS = {
    ministerio: {
      ingreso: ['Ítem mensual', 'Venta / actividad', 'Ofrenda especial', 'Donación', 'Otro ingreso'],
      gasto: ['Materiales', 'Alimentación', 'Transporte', 'Equipamiento', 'Decoración', 'Impresiones', 'Regalos / premios', 'Ayuda social', 'Actividad / evento', 'Aportes y cuotas', 'Evangelismo y misiones', 'Otro gasto']
    },
    general: { ingreso: aplanar(GRUPOS.ingreso), gasto: aplanar(GRUPOS.gasto) }
  };
  // Categorías que solo se crean automáticamente al transferir un ítem
  var RESERVADAS = { ministerio: 'Ítem mensual', general: 'Asignación ministerios' };
  var SALDO_INICIAL = 'Saldo inicial';
  // Transferencia extra de la tesorería general a un ministerio (además del ítem): ingreso de esta categoría en el ministerio
  var APORTE = 'Aporte de tesorería';
  // Las cuotas de actividades se registran solo desde la actividad
  var CUOTA = 'Cuota de actividad';
  // En la tesorería general las cuotas de una actividad entran como ingreso de esta categoría
  var CUOTA_GENERAL = 'Actividades';
  // Diezmos (regulares y especiales): solo desde el apartado Diezmos
  var CAT_DIEZMOS = ['Diezmos', 'Diezmos especiales'];
  var MEDIOS = ['Efectivo', 'Transferencia', 'Depósito', 'Cheque', 'Tarjeta'];
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  var MAX_ARCHIVO_B64 = 11 * 1024 * 1024; // ~8 MB reales
  var MAX_MONTO = 1000000000;

  // ---------------------------------------------------------------
  // Utilidades puras
  // ---------------------------------------------------------------
  function TesoError(msg, code) {
    var e = new Error(msg);
    e.code = code || 'ERR';
    return e;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toBool(v) { return v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true'; }
  // Formato AAAA-MM-DD y además una fecha que exista (rechaza 2026-02-30, 2026-11-00, etc.)
  function isDate(s) {
    var t = String(s);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
    var y = +t.slice(0, 4), m = +t.slice(5, 7), d = +t.slice(8, 10);
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  function isMonth(s) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s)); }
  function prevMonth(m) {
    var y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1;
    if (mo === 0) { y--; mo = 12; }
    return y + '-' + pad(mo);
  }
  function nextMonth(m) {
    var y = +m.slice(0, 4), mo = +m.slice(5, 7) + 1;
    if (mo === 13) { y++; mo = 1; }
    return y + '-' + pad(mo);
  }
  function pesos(n) {
    var v = Math.round(Number(n) || 0), neg = v < 0;
    var t = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (neg ? '-$' : '$') + t;
  }
  function labelMes(m) { return MESES[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); }
  function normalize(table, row) {
    var out = {};
    TABLES[table].forEach(function (k) {
      var v = row[k];
      if (v === undefined || v === null) v = '';
      if (NUMERIC[k]) v = v === '' ? 0 : Number(v) || 0;
      else if (BOOL[k]) v = toBool(v);
      else v = String(v);
      out[k] = v;
    });
    return out;
  }
  // Contraseñas nuevas: 'v3$' + 12000 vueltas de SHA-256 (más lento de adivinar).
  // Las anteriores ('v2$' con 3000 vueltas, o sin prefijo con 200) se siguen aceptando y se actualizan al ingresar.
  var PASS_VUELTAS = 12000;
  var PASS_MIN = 8;
  function vueltasHash(pass, salt, sha256Hex, n) {
    var h = salt + '|' + pass;
    for (var i = 0; i < n; i++) h = sha256Hex(h + salt);
    return h;
  }
  function hashPassword(pass, salt, sha256Hex) { return 'v3$' + vueltasHash(pass, salt, sha256Hex, PASS_VUELTAS); }
  function hashLegado(pass, salt, sha256Hex) {
    var h = salt + '|' + pass;
    for (var i = 0; i < 200; i++) h = sha256Hex(h + salt);
    return h;
  }
  function passwordOk(pass, u, sha256Hex) {
    var hash = String(u.hash || '');
    var calc = hash.indexOf('v3$') === 0 ? hashPassword(pass, u.salt, sha256Hex)
      : hash.indexOf('v2$') === 0 ? 'v2$' + vueltasHash(pass, u.salt, sha256Hex, 3000) : hashLegado(pass, u.salt, sha256Hex);
    return iguales(calc, hash);
  }
  // Comparación en tiempo constante (no revela cuántos caracteres coinciden)
  function iguales(a, b) {
    a = String(a); b = String(b);
    var dif = a.length ^ b.length;
    for (var i = 0; i < Math.max(a.length, b.length); i++) dif |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    return dif === 0;
  }
  // Roles: administrador, tesorero y pastor = acceso completo; secretaria = solo miembros; lider = su ministerio
  // discipulado = líder de un grupo de discipulado: solo ve y toma la asistencia de su grupo (grupoId)
  var ROLES = ['admin', 'tesorero', 'pastor', 'secretaria', 'lider', 'discipulado'];
  var ADMIN = ['admin', 'tesorero', 'pastor'];
  // Presupuesto general de un mes: el último cambio con "desde" <= mes. Sin historial, el monto único antiguo.
  function presupuestoVigente(hist, legado, mes) {
    var lista = hist && hist.length ? hist : (Number(legado) > 0 ? [{ desde: '2000-01', monto: Number(legado) }] : []);
    var v = 0;
    lista.forEach(function (h) { if (h.desde <= mes) v = Number(h.monto) || 0; });
    return v;
  }
  var MIEMBROS = ['admin', 'tesorero', 'pastor', 'secretaria'];
  var CON_MINISTERIO = ['admin', 'tesorero', 'pastor', 'lider'];
  // Asistencia (cultos, discipulados y reuniones de ministerios): solo pastor, secretaría y administrador
  var ASISTENCIA = ['admin', 'pastor', 'secretaria'];
  // Asistencia de las reuniones de un ministerio: su líder, el pastor y el administrador
  var ASIST_MIN = ['admin', 'pastor', 'lider'];
  // Asistencia de un grupo de discipulado: además, el líder de ese grupo
  var ASIST_HOGAR = ['admin', 'pastor', 'secretaria', 'discipulado'];
  function esAdmin(u) { return !!u && ADMIN.indexOf(u.rol) >= 0; }
  // Ministerios que lidera un usuario: ministerioIds (varios, separados por coma) o, si no, ministerioId
  function idsMinisterios(u) {
    var ids = String((u && u.ministerioIds) || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    if (!ids.length && u && u.ministerioId) ids = [String(u.ministerioId)];
    return ids;
  }
  function lideraMin(u, mid) { return !!u && !!mid && idsMinisterios(u).indexOf(String(mid)) >= 0 && (u.rol === 'lider' || ADMIN.indexOf(u.rol) >= 0); }
  function publicUser(u) {
    return { id: u.id, nombre: u.nombre, usuario: u.usuario, rol: u.rol, ministerioId: u.ministerioId, ministerioIds: idsMinisterios(u), grupoId: u.grupoId || '', email: u.email, email2: u.email2 || '', activo: u.activo, debeCambiarPass: u.debeCambiarPass };
  }

  // ---------------------------------------------------------------
  // Instancia con un entorno concreto
  // env = { store, files, crypto:{sha256Hex,hmacHex}, uuid(), now(), today(), secret, extra }
  // ---------------------------------------------------------------
  function create(env) {
    var store = env.store;
    var files = env.files;

    // Cada tabla se lee y normaliza una sola vez por consulta (y se vuelve a leer si se escribe en ella).
    // Se entregan copias: quien modifique una fila no cambia la memoria.
    var memo = {};
    function cargar(t) {
      if (!memo[t]) {
        var rows = store.read(t).map(function (r) { return normalize(t, r); });
        var porId = {};
        rows.forEach(function (r) { if (!porId[r.id]) porId[r.id] = r; });
        memo[t] = { rows: rows, porId: porId };
      }
      return memo[t];
    }
    function copia(r) { return Object.assign({}, r); }
    function all(t) { return cargar(t).rows.map(copia); }
    function find(t, id) {
      var r = cargar(t).porId[String(id)];
      return r ? copia(r) : null;
    }
    function insert(t, row) { var r = normalize(t, row); anotar('crear', t, null, r); store.insert(t, r); delete memo[t]; return r; }
    function insertMany(t, rows) {
      var rs = rows.map(function (row) { return normalize(t, row); });
      rs.forEach(function (r) { anotar('crear', t, null, r); });
      if (store.insertMany) store.insertMany(t, rs);
      else rs.forEach(function (r) { store.insert(t, r); });
      delete memo[t];
      return rs;
    }
    function update(t, id, patch) {
      var cur = find(t, id);
      if (!cur) throw TesoError('Registro no encontrado');
      var extra = { id: cur.id };
      // quién hizo la última modificación
      if (registro && TABLES[t].indexOf('actualizadoPor') >= 0) extra.actualizadoPor = registro.usuarioId;
      var r = normalize(t, Object.assign({}, cur, patch, extra));
      if (t === 'Miembros' && registro && String(cur.celular || '') !== String(r.celular || '')) {
        r.celularPor = registro.usuarioId; r.celularEn = env.now();
        r.celularRevisar = ADMIN.indexOf(registro.rol) >= 0 || !r.celular ? '' : 'si';
      }
      anotar('editar', t, cur, r);
      store.update(t, cur.id, r);
      delete memo[t];
      return r;
    }
    function remove(t, id) {
      var cur = find(t, id);
      if (cur) anotar('borrar', t, cur, null);
      store.remove(t, String(id)); delete memo[t];
    }

    // ---------------- Registro de cambios ----------------
    // Cada acción que modifica datos deja una fila en la tabla interna "_cambios": quién, cuándo, qué acción
    // y qué cambió (antes -> después). En Supabase esas filas no se cargan en cada consulta (ver teso_cambios).
    var registro = null;
    var NO_REGISTRAR = { id: 1, salt: 1, hash: 1, sesionDesde: 1, creadoEn: 1, creadoPor: 1, actualizadoEn: 1, actualizadoPor: 1, celularPor: 1, celularEn: 1, celularRevisar: 1, movId: 1 };
    var CLAVES = ['nombre', 'descripcion', 'tipo', 'categoria', 'monto', 'mes', 'fecha', 'estado', 'miembroId', 'conyugeId', 'ministerioId', 'actividadId', 'rol', 'valor'];
    var MAX_DETALLE = 40, MAX_IDS = 3000;
    // Asistencia, visitas y discipulados: solo los ven quienes tienen acceso a Asistencia (no el tesorero)
    var TABLAS_ASISTENCIA = { Asistencias: 1, AsistenciasMinisterios: 1, Visitas: 1, GruposHogar: 1, PersonasHogar: 1, AsistenciasHogar: 1 };
    function limpiarCambios(rol, lista) {
      if (ASISTENCIA.indexOf(rol) >= 0) return lista;
      return lista.map(function (c) {
        var det = (c.detalle || []).filter(function (d) { return !TABLAS_ASISTENCIA[d.tabla]; });
        if (det.length === (c.detalle || []).length) return c;
        var quitados = (c.detalle || []).length - det.length;
        return Object.assign({}, c, { detalle: det, n: Math.max(0, (c.n || 0) - quitados), ids: (c.ids || []).filter(function (id) { return det.some(function (d) { return d.id === id; }); }) });
      }).filter(function (c) { return c.detalle.length > 0; });
    }
    function nombreDe(t, id) { var r = id && cargar(t).porId[String(id)]; return r ? r.nombre : ''; }
    // partes de una actividad, en palabras: "Noche sábado 23"; si la parte ya no existe, por su tipo y fecha
    function nombresPartes(actividadId, ids) {
      var a = find('Actividades', actividadId), nom = {};
      (a ? partesDe(a) : []).forEach(function (x) { nom[x.id] = x.nombre; });
      var T = { noche: 'Noche', dia: 'Por el día', desayuno: 'Desayuno', almuerzo: 'Almuerzo', cena: 'Cena' };
      return String(ids).split(',').filter(Boolean).map(function (id) {
        var m = /^([a-z]+)-(\d{4})-(\d{2})-(\d{2})$/.exec(id);
        return nom[id] || (m && T[m[1]] ? T[m[1]] + ' ' + m[4] + '-' + m[3] : 'otro cobro');
      }).join(', ');
    }
    function valorLegible(k, v, r) {
      if (v === undefined || v === null) v = '';
      if (k === 'sinPartes' && v) { v = nombresPartes(r && r.actividadId, v); return v.length > 240 ? v.slice(0, 239) + '\u2026' : v; }
      if (k === 'partes' && v) {
        var lp = partesDe({ partes: v });
        return lp.length + (lp.length === 1 ? ' parte' : ' partes') + ' · $' + String(cuotaPersona({ partes: v }, {})).replace(/\B(?=(\d{3})+$)/g, '.') + ' completo';
      }
      if (k === 'cargoDe' && v) { var ad = find('Inscripciones', v); v = ad ? ad.nombre || nombreDe('Miembros', ad.miembroId) || v : v; }
      if ((k === 'miembroId' || k === 'conyugeId' || k === 'miembroId2') && v) v = nombreDe('Miembros', v) || v;
      else if (k === 'actividadId' && v) v = nombreDe('Actividades', v) || 'una actividad eliminada';
      else if (k === 'ministerioId' && v) v = nombreDe('Ministerios', v) || v;
      else if (k === 'ministerioIds' && v) v = String(v).split(',').map(function (x) { x = x.trim(); return nombreDe('Ministerios', x) || x; }).filter(Boolean).join(', ');
      else if (k === 'grupoId' && v) v = nombreDe('GruposHogar', v) || v;
      v = String(v);
      return v.length > 80 ? v.slice(0, 79) + '\u2026' : v;
    }
    function etiquetaDe(t, r) {
      if (t === 'Diezmos') {
        var quien = nombreDe('Miembros', r.miembroId) + (r.conyugeId ? ' y ' + nombreDe('Miembros', r.conyugeId) : '');
        return 'Diezmo de ' + (quien || '-') + (r.mes ? ' · ' + labelMes(r.mes) : '');
      }
      if (t === 'Rendiciones') return 'Rendición de ' + nombreDe('Ministerios', r.ministerioId) + ' · ' + labelMes(r.mes);
      if (t === 'Transferencias') return 'Ítem de ' + nombreDe('Ministerios', r.ministerioId) + ' · ' + labelMes(r.mes);
      if (t === 'Config') return 'Configuración: ' + r.id;
      if (t === 'Inscripciones') {
        var quienI = r.nombre || nombreDe('Miembros', r.miembroId) || nombreDe('Integrantes', r.integranteId);
        return 'Inscripción ' + (quienI ? 'de ' + quienI + ' ' : '') + 'en ' + nombreDe('Actividades', r.actividadId);
      }
      if (t === 'CompromisosTemplo' || t === 'AportesTemplo') {
        var cE = t === 'AportesTemplo' ? find('CompromisosTemplo', r.compromisoId) : r;
        var quienT = (r.miembroId ? nombreDe('Miembros', r.miembroId) : (cE && cE.nombre) || '') + (r.conyugeId ? ' y ' + nombreDe('Miembros', r.conyugeId) : '');
        return (t === 'CompromisosTemplo' ? 'Compromiso pro templo de ' : 'Aporte pro templo de ') + (quienT || '-') + (t === 'AportesTemplo' && r.mes ? ' · ' + labelMes(r.mes) : '');
      }
      if (t === 'Miembros' && r.nombre) return r.nombre;
      var e = r.nombre || r.descripcion || r.categoria || r.actividad || r.id;
      if ((t === 'MovimientosGenerales' || t === 'MovimientosMinisterios') && r.fecha) e += ' · ' + r.fecha.split('-').reverse().join('-');
      return String(e).slice(0, 120);
    }
    function anotar(op, t, antes, despues) {
      if (!registro) return;
      var r = despues || antes, campos = [];
      if (op === 'editar') {
        TABLES[t].forEach(function (k) {
          if (!NO_REGISTRAR[k] && String(antes[k]) !== String(despues[k])) campos.push([k, valorLegible(k, antes[k], antes), valorLegible(k, despues[k], despues)]);
        });
        if (t === 'Usuarios' && antes.hash !== despues.hash) campos.push(['contraseña', '***', '(cambiada)']);
        if (!campos.length) return; // nada visible cambió (p. ej. solo la fecha de actualización)
      } else {
        CLAVES.forEach(function (k) {
          if (TABLES[t].indexOf(k) >= 0 && r[k] !== '' && r[k] !== 0 && r[k] !== undefined) campos.push(op === 'crear' ? [k, '', valorLegible(k, r[k], r)] : [k, valorLegible(k, r[k], r), '']);
        });
      }
      registro.n++;
      if (registro.ids.length < MAX_IDS && registro.ids.indexOf(String(r.id)) < 0) registro.ids.push(String(r.id));
      if (registro.detalle.length < MAX_DETALLE) registro.detalle.push({ tabla: t, id: String(r.id), op: op, etiqueta: etiquetaDe(t, r), campos: campos.slice(0, 15) });
    }
    function guardarRegistro(action) {
      if (!registro || !registro.n) return;
      store.insert('_cambios', {
        id: uid(), t: env.now(), usuarioId: registro.usuarioId, usuario: registro.usuario, rol: registro.rol,
        accion: action, n: registro.n, detalle: registro.detalle, ids: registro.ids
      });
      // donde los registros sí se cargan (modo demo) se guardan solo los más recientes
      var cs = store.read('_cambios');
      if (cs.length > 600) cs.slice().sort(function (a, b) { return String(a.t).localeCompare(String(b.t)); }).slice(0, cs.length - 500).forEach(function (x) { store.remove('_cambios', x.id); });
    }
    // tesorería confirma un celular que cambió otra persona (líder o secretaría): ya se le puede enviar el resumen
    function confirmarCelular(user, p) {
      var m = find('Miembros', p.id);
      if (!m) throw TesoError('Miembro no encontrado');
      if (m.celularRevisar !== 'si') return { id: m.id };
      if (String(p.celular || '') !== String(m.celular || '')) throw TesoError('El celular de ' + m.nombre + ' cambió mientras lo revisabas: vuelve a abrir la lista.');
      update('Miembros', m.id, { celularRevisar: '', actualizadoEn: env.now() });
      return { id: m.id };
    }
    function getCambios(user, p) {
      var lista = store.read('_cambios');
      if (p.registro) lista = lista.filter(function (x) { return (x.ids || []).indexOf(String(p.registro)) >= 0 || (x.detalle || []).some(function (d) { return d.id === String(p.registro); }); });
      // páginas por (fecha, id): no se salta registros con la misma fecha en el corte
      if (p.antesDe) lista = lista.filter(function (x) { return String(x.t) < String(p.antesDe) || (String(x.t) === String(p.antesDe) && String(x.id) < String(p.antesId || '')); });
      var lim = Math.min(Math.max(Number(p.limite) || 100, 1), 500);
      lista = lista.slice().sort(function (a, b) { return String(b.t).localeCompare(String(a.t)) || String(b.id).localeCompare(String(a.id)); }).slice(0, lim);
      return { cambios: limpiarCambios(user.rol, lista), leidos: lista.length };
    }
    function uid() { return String(env.uuid()).replace(/-/g, '').slice(0, 14); }

    // ---------------- Autenticación ----------------
    var SESION_MS = 7 * 24 * 3600 * 1000; // 7 días
    function signToken(u) {
      var exp = Date.now() + SESION_MS;
      var p = u.id + '.' + exp + '.' + u.hash.slice(-10);
      return p + '.' + env.crypto.hmacHex(p, env.secret);
    }
    function verifyToken(tok) {
      var parts = String(tok || '').split('.');
      if (parts.length !== 4) throw TesoError('Debes iniciar sesión', 'AUTH');
      var p = parts.slice(0, 3).join('.');
      if (!iguales(env.crypto.hmacHex(p, env.secret), parts[3])) throw TesoError('Sesión inválida', 'AUTH');
      if (+parts[1] < Date.now()) throw TesoError('Tu sesión expiró, vuelve a ingresar', 'AUTH');
      var u = find('Usuarios', parts[0]);
      if (!u || !u.activo) throw TesoError('Usuario no habilitado', 'AUTH');
      if (!iguales(u.hash.slice(-10), parts[2])) throw TesoError('Tu contraseña cambió, vuelve a ingresar', 'AUTH');
      // "Cerrar sesión en todos los dispositivos": vale solo lo emitido después de esa fecha
      if (Number(u.sesionDesde) && (+parts[1] - SESION_MS) < Number(u.sesionDesde)) throw TesoError('Se cerró la sesión en todos los dispositivos, vuelve a ingresar', 'AUTH');
      return u;
    }

    // Límite de intentos: 5 fallos seguidos bloquean ese usuario por 15 minutos.
    // env.limites = { get(clave), put(clave, valor, segundos), remove(clave) } (opcional, en el servidor usa CacheService)
    var MAX_INTENTOS = 5, BLOQUEO_SEG = 15 * 60;
    function exigirNoBloqueado(clave) {
      if (env.limites && (Number(env.limites.get(clave)) || 0) >= MAX_INTENTOS) {
        throw TesoError('Demasiados intentos fallidos. Espera 15 minutos antes de volver a intentar.', 'BLOQUEO');
      }
    }
    function registrarFallo(clave) {
      if (env.limites) env.limites.put(clave, String((Number(env.limites.get(clave)) || 0) + 1), BLOQUEO_SEG);
    }
    function limpiarFallos(clave) { if (env.limites) env.limites.remove(clave); }

    function login(_, p) {
      var usuario = String(p.usuario || '').trim().toLowerCase().slice(0, 60);
      var clave = 'login:' + usuario;
      exigirNoBloqueado(clave);
      var u = all('Usuarios').filter(function (x) { return x.usuario === usuario; })[0];
      // se calcula la clave aunque el usuario no exista: la demora no revela qué usuarios existen
      var claveOk = passwordOk(String(p.password || ''), u || { hash: 'v3$-', salt: 'sin-usuario' }, env.crypto.sha256Hex);
      if (!u || !u.activo || !claveOk) {
        registrarFallo(clave);
        throw TesoError('Usuario o contraseña incorrectos');
      }
      limpiarFallos(clave);
      // Con el ingreso con Google activo, la contraseña queda solo como respaldo del administrador
      if (env.soloGoogle && u.rol !== 'admin') throw TesoError('Tu usuario ingresa con su cuenta de Google: usa el botón “Continuar con Google”.');
      // Contraseña con el formato antiguo: se guarda con el nuevo (más resistente)
      if (String(u.hash).indexOf('v3$') !== 0) {
        var salt = uid();
        u = update('Usuarios', u.id, { salt: salt, hash: hashPassword(String(p.password || ''), salt, env.crypto.sha256Hex) });
      }
      return { token: signToken(u), user: publicUser(u) };
    }

    // Ingreso con Google: la función del servidor ya verificó la credencial de Google (firma, emisor, destino y
    // correo verificado) y entrega aquí el correo en env.identidadGoogle. Entra el usuario activo con ese correo,
    // con el rol que tiene asignado.
    function normalCorreo(e) { return String(e || '').trim().toLowerCase(); }
    function loginGoogle() {
      var idg = env.identidadGoogle;
      if (!idg || !idg.email) throw TesoError('El ingreso con cuenta de Google o Microsoft no está disponible en este momento.');
      var correo = normalCorreo(idg.email);
      var clave = 'google:' + correo;
      exigirNoBloqueado(clave);
      var coinciden = all('Usuarios').filter(function (x) { return (normalCorreo(x.email) === correo || normalCorreo(x.email2) === correo) && x.activo; });
      // un correo identifica a una sola persona: si está en varios usuarios, no se adivina con qué rol entra
      if (coinciden.length > 1) throw TesoError('La cuenta ' + correo + ' está registrada en más de un usuario (' + coinciden.map(function (x) { return x.usuario; }).join(', ') + '). El administrador debe dejarla en uno solo (Configuración → Usuarios).');
      var u = coinciden[0];
      if (!u) {
        registrarFallo(clave);
        throw TesoError('La cuenta ' + correo + ' no tiene acceso a la página. Pide al administrador que registre ese correo en Configuración → Usuarios.');
      }
      limpiarFallos(clave);
      // con Google no hay contraseña que cambiar
      if (u.debeCambiarPass) u = update('Usuarios', u.id, { debeCambiarPass: false });
      return { token: signToken(u), user: publicUser(u) };
    }

    function me(user) { return { user: publicUser(user) }; }

    function cerrarSesiones(user) {
      update('Usuarios', user.id, { sesionDesde: String(Date.now()) });
      return { ok: true };
    }

    function cambiarPassword(user, p) {
      var clave = 'pass:' + user.id;
      exigirNoBloqueado(clave);
      if (!passwordOk(String(p.actual || ''), user, env.crypto.sha256Hex)) { registrarFallo(clave); throw TesoError('La contraseña actual no es correcta'); }
      limpiarFallos(clave);
      var nueva = String(p.nueva || '');
      if (nueva.length < PASS_MIN) throw TesoError('La nueva contraseña debe tener al menos ' + PASS_MIN + ' caracteres');
      var salt = uid();
      var u = update('Usuarios', user.id, { salt: salt, hash: hashPassword(nueva, salt, env.crypto.sha256Hex), debeCambiarPass: false });
      return { token: signToken(u), user: publicUser(u) };
    }

    // ---------------- Lectura ----------------
    function config() {
      var c = { nombreIglesia: 'Iglesia Bautista El Redentor', saldoInicial: 0, fechaSaldoInicial: '', presupuestoGeneral: 0, presupuestosGenerales: [] };
      all('Config').forEach(function (r) {
        if (r.id === 'saldoInicial' || r.id === 'presupuestoGeneral') c[r.id] = Number(r.valor) || 0;
        else if (r.id === 'presupuestosGenerales') {
          try { c.presupuestosGenerales = JSON.parse(r.valor || '[]') || []; } catch (e) { c.presupuestosGenerales = []; }
        } else if (r.id !== 'presupuesto') c[r.id] = r.valor;
      });
      c.presupuestosGenerales = c.presupuestosGenerales
        .filter(function (h) { return h && /^\d{4}-\d{2}$/.test(h.desde); })
        .map(function (h) { return { desde: h.desde, monto: Math.round(Number(h.monto) || 0) }; })
        .sort(function (a, b) { return a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0; });
      // historial = el monto único antiguo, vigente desde siempre
      if (!c.presupuestosGenerales.length && c.presupuestoGeneral > 0) c.presupuestosGenerales = [{ desde: '2000-01', monto: c.presupuestoGeneral }];
      c.presupuestoGeneral = presupuestoVigente(c.presupuestosGenerales, 0, env.today().slice(0, 7)); // el de este mes
      // presupuesto mensual por categoría de gasto (objeto { categoría: monto })
      try { c.presupuestoCategorias = c.presupuestoCategorias ? JSON.parse(c.presupuestoCategorias) : null; } catch (e) { c.presupuestoCategorias = null; }
      if (!c.presupuestoCategorias || typeof c.presupuestoCategorias !== 'object') c.presupuestoCategorias = {};
      return c;
    }

    function getData(user) {
      var base = {
        user: publicUser(user),
        config: config(),
        categorias: CATEGORIAS,
        grupos: GRUPOS,
        reservadas: RESERVADAS,
        medios: MEDIOS,
        hoy: env.today(),
        extra: env.extra || {}
      };
      if (user.rol === 'discipulado') {
        // solo su grupo: sus personas y sus asistencias (no recibe Miembros, dinero ni otros grupos)
        var gid = user.grupoId;
        base.ministerios = []; base.usuarios = [publicUser(user)];
        base.movMinisterios = []; base.movGenerales = []; base.rendiciones = []; base.transferencias = [];
        base.miembros = []; base.diezmos = [];
        base.integrantes = []; base.actividades = []; base.inscripciones = []; base.miembrosEnlace = [];
        base.asistencias = []; base.personasAsistencia = []; base.asistenciasMin = []; base.ministeriosAsistencia = [];
        base.gruposHogar = gid ? all('GruposHogar').filter(function (g) { return g.id === gid; }) : [];
        base.personasHogar = gid ? personasHogar().filter(function (x) { return x.grupoId === gid; }) : [];
        base.asistenciasHogar = gid ? all('AsistenciasHogar').filter(function (a) { return a.grupoId === gid; }) : [];
        base.extra = {};
        base.config = { nombreIglesia: base.config.nombreIglesia };
        return base;
      }
      if (user.rol === 'secretaria') {
        base.ministerios = []; base.usuarios = [publicUser(user)];
        base.movMinisterios = []; base.movGenerales = []; base.rendiciones = []; base.transferencias = [];
        base.miembros = all('Miembros');
        base.diezmos = [];
        base.integrantes = []; base.actividades = []; base.inscripciones = []; base.miembrosEnlace = [];
        base.asistencias = all('Asistencias'); base.personasAsistencia = personasAsistencia(true);
        datosAsistenciaExtra(base, true);
        base.extra = {};
        base.config = { nombreIglesia: base.config.nombreIglesia };
        return base;
      }
      if (esAdmin(user)) {
        base.ministerios = all('Ministerios');
        base.usuarios = all('Usuarios').map(publicUser);
        base.movMinisterios = all('MovimientosMinisterios');
        base.movGenerales = all('MovimientosGenerales');
        base.rendiciones = all('Rendiciones');
        base.transferencias = all('Transferencias');
        base.miembros = all('Miembros');
        base.diezmos = all('Diezmos');
        base.compromisosTemplo = all('CompromisosTemplo');
        base.aportesTemplo = all('AportesTemplo');
        base.integrantes = vistaIntegrantes(all('Integrantes'));
        base.actividades = all('Actividades');
        base.inscripciones = all('Inscripciones');
        base.miembrosEnlace = miembrosEnlace();
        if (ASISTENCIA.indexOf(user.rol) >= 0) {
          base.asistencias = all('Asistencias');
          base.personasAsistencia = personasAsistencia();
          datosAsistenciaExtra(base, false);
        } else {
          // tesorero: no ve asistencia (salvo la de los ministerios que él mismo lidera)
          base.asistencias = []; base.personasAsistencia = [];
          base.asistenciasMin = all('AsistenciasMinisterios').filter(function (a) { return lideraMin(user, a.ministerioId); });
          base.gruposHogar = []; base.personasHogar = []; base.asistenciasHogar = [];
        }
      } else {
        var mids = idsMinisterios(user);
        var own = function (r) { return mids.indexOf(r.ministerioId) >= 0; };
        base.ministerios = all('Ministerios').filter(function (m) { return mids.indexOf(m.id) >= 0; });
        base.usuarios = [publicUser(user)];
        base.movMinisterios = all('MovimientosMinisterios').filter(own);
        base.movGenerales = [];
        base.rendiciones = all('Rendiciones').filter(own);
        base.transferencias = all('Transferencias').filter(own);
        base.miembros = [];
        base.diezmos = [];
        // Listado propio y actividades: solo si el ministerio lo tiene habilitado
        var conActIds = {};
        base.ministerios.forEach(function (m) { if (m.actividades === 'si') conActIds[m.id] = true; });
        var conAct = Object.keys(conActIds).length > 0;
        var ownAct = function (r) { return !!conActIds[r.ministerioId]; };
        // El líder no recibe datos de las fichas de Miembros: solo el nombre del enlazado
        base.integrantes = conAct ? vistaIntegrantes(all('Integrantes').filter(ownAct)) : [];
        base.actividades = conAct ? all('Actividades').filter(ownAct) : [];
        var actIds = {};
        base.actividades.forEach(function (a) { actIds[a.id] = 1; });
        base.inscripciones = conAct ? all('Inscripciones').filter(function (x) { return actIds[x.actividadId]; }) : [];
        // El enlace con la ficha de Miembros lo hace tesorería: el líder no recibe el registro de miembros
        base.miembrosEnlace = [];
        base.asistencias = []; base.personasAsistencia = [];
        base.asistenciasMin = conAct ? all('AsistenciasMinisterios').filter(ownAct) : [];
        base.gruposHogar = []; base.personasHogar = []; base.asistenciasHogar = [];
        base.extra = {};
        // El líder no recibe saldo de caja ni presupuesto de la tesorería general
        base.config = { nombreIglesia: base.config.nombreIglesia };
      }
      return base;
    }

    // Datos de la página Asistencia: discipulados y reuniones de los ministerios con listado.
    // La secretaría no recibe los listados completos de los ministerios: solo nombre y si es miembro.
    function datosAsistenciaExtra(base, soloNombres) {
      var mins = all('Ministerios').filter(function (m) { return m.actividades === 'si' && toBool(m.activo); });
      var ids = {};
      mins.forEach(function (m) { ids[m.id] = true; });
      base.asistenciasMin = all('AsistenciasMinisterios').filter(function (a) { return ids[a.ministerioId]; });
      base.ministeriosAsistencia = mins.map(function (m) { return { id: m.id, nombre: m.nombre, icono: m.icono, color: m.color, porMatrimonio: m.porMatrimonio || '' }; });
      if (soloNombres) base.integrantesAsistencia = vistaIntegrantes(all('Integrantes').filter(function (i) { return ids[i.ministerioId]; })).map(function (i) {
        return { id: i.id, ministerioId: i.ministerioId, nombre: i.nombre, esMiembro: i.esMiembro, activo: i.activo, creadoEn: i.creadoEn, terceraEdad: i.terceraEdad, inactivoAnio: i.inactivoAnio };
      });
      base.gruposHogar = all('GruposHogar');
      base.personasHogar = personasHogar();
      base.asistenciasHogar = all('AsistenciasHogar');
    }

    // ---------------- Discipulados en hogares ----------------
    // Los miembros enlazados muestran el nombre y celular de su ficha de Miembros
    function personasHogar() {
      var mb = {};
      all('Miembros').forEach(function (m) { mb[m.id] = m; });
      return all('PersonasHogar').map(function (x) {
        var m = x.miembroId ? mb[x.miembroId] : null;
        return Object.assign({}, x, { nombre: m ? m.nombre : x.nombre, celular: m ? (m.celular || x.celular) : x.celular, esMiembro: !!m, activo: toBool(x.activo), terceraEdad: !!m && m.estado === 'activo' && m.terceraEdad === 'si', inactivoAnio: inactivoEsteAnio(m) });
      });
    }
    function saveGrupoHogar(user, p) {
      var nombre = String(p.nombre || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!nombre) throw TesoError('Escribe el nombre del grupo');
      var actual = p.id ? find('GruposHogar', p.id) : null;
      if (p.id && !actual) throw TesoError('Ese grupo ya no existe');
      var dup = all('GruposHogar').some(function (g) { return normalNombre(g.nombre) === normalNombre(nombre) && g.id !== p.id; });
      if (dup) throw TesoError('Ya hay un grupo llamado ' + nombre);
      // Líderes: uno o dos miembros (generalmente un matrimonio). "encargado" guarda sus nombres para el respaldo.
      var lideres = [];
      (Array.isArray(p.lideres) ? p.lideres : String(p.lideres || '').split(',')).map(String).forEach(function (id) {
        id = id.trim();
        if (!id || lideres.indexOf(id) >= 0) return;
        if (!find('Miembros', id)) throw TesoError('Uno de los líderes ya no está en el registro de miembros');
        lideres.push(id);
      });
      if (lideres.length > 2) throw TesoError('Elige como máximo dos líderes');
      var now = env.now();
      var d = {
        nombre: nombre, sector: String(p.sector || '').trim().slice(0, 60),
        lideres: lideres.join(','),
        encargado: lideres.length ? lideres.map(function (id) { return find('Miembros', id).nombre; }).join(' y ') : String(p.encargado || '').trim().slice(0, 80),
        dia: String(p.dia || '').trim().slice(0, 40), notas: String(p.notas || '').trim().slice(0, 300),
        activo: p.activo === undefined ? true : !!p.activo, actualizadoEn: now
      };
      var g = actual ? update('GruposHogar', actual.id, d) : insert('GruposHogar', Object.assign(d, { id: uid(), creadoEn: now }));
      // los líderes también son parte del grupo (aparecen al tomar asistencia)
      var del = all('PersonasHogar').filter(function (x) { return x.grupoId === g.id; });
      lideres.forEach(function (id) {
        var ya = del.filter(function (x) { return x.miembroId === id; })[0];
        if (!ya) insert('PersonasHogar', { id: uid(), grupoId: g.id, tipo: 'integrante', miembroId: id, nombre: '', celular: '', notas: '', activo: true, creadoEn: now, actualizadoEn: now });
        else if (!toBool(ya.activo)) update('PersonasHogar', ya.id, { activo: true, actualizadoEn: now });
      });
      return g;
    }
    // El líder de discipulado solo puede tocar su propio grupo
    function exigirGrupo(user, grupoId) {
      if (user.rol === 'discipulado' && (!user.grupoId || grupoId !== user.grupoId)) throw TesoError('No tienes permiso', 'FORBIDDEN');
    }
    function deleteGrupoHogar(user, p) {
      var g = find('GruposHogar', p.id);
      if (!g) throw TesoError('Ese grupo ya no existe');
      var lider = all('Usuarios').filter(function (u) { return u.rol === 'discipulado' && u.grupoId === g.id; })[0];
      if (lider) throw TesoError('El usuario ' + lider.usuario + ' es líder de este grupo: cámbialo de grupo o elimínalo antes');
      if (all('AsistenciasHogar').some(function (a) { return a.grupoId === g.id; })) throw TesoError('El grupo tiene asistencias registradas: márcalo como inactivo en vez de eliminarlo');
      all('PersonasHogar').forEach(function (x) { if (x.grupoId === g.id) remove('PersonasHogar', x.id); });
      remove('GruposHogar', g.id);
      return { id: g.id };
    }
    // tipo: 'integrante' (miembro enlazado con miembroId, o no miembro) o 'visita' (con su contacto)
    function savePersonaHogar(user, p) {
      var actual = p.id ? find('PersonasHogar', p.id) : null;
      if (p.id && !actual) throw TesoError('Esa persona ya no está en el grupo');
      var grupoId = actual ? actual.grupoId : String(p.grupoId || '');
      if (!find('GruposHogar', grupoId)) throw TesoError('Elige el grupo');
      exigirGrupo(user, grupoId);
      var tipo = p.tipo === 'visita' ? 'visita' : 'integrante';
      var miembroId = tipo === 'integrante' ? String(p.miembroId || '') : '';
      // el líder de discipulado no enlaza fichas de Miembros (no tiene acceso al registro)
      if (user.rol === 'discipulado' && miembroId !== String((actual && actual.miembroId) || '')) throw TesoError('Los miembros del grupo los agrega la secretaría o el pastor', 'FORBIDDEN');
      var mb = miembroId ? find('Miembros', miembroId) : null;
      if (miembroId && !mb) throw TesoError('Ese miembro ya no está en el registro');
      var nombre = mb ? mb.nombre : String(p.nombre || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!nombre) throw TesoError('Escribe el nombre');
      var otros = all('PersonasHogar').filter(function (x) { return x.grupoId === grupoId && x.id !== (actual && actual.id); });
      if (mb && otros.some(function (x) { return x.miembroId === mb.id; })) throw TesoError(mb.nombre + ' ya está en este grupo');
      if (!mb && otros.some(function (x) { return !x.miembroId && normalNombre(x.nombre) === normalNombre(nombre); })) throw TesoError(nombre + ' ya está en este grupo');
      // la misma persona no debe quedar dos veces (una como miembro y otra como no miembro)
      var nombreDe = function (x) { var m = x.miembroId && find('Miembros', x.miembroId); return m ? m.nombre : x.nombre; };
      if (!mb && otros.some(function (x) { return x.miembroId && normalNombre(nombreDe(x)) === normalNombre(nombre); })) throw TesoError(nombre + ' ya está en este grupo como miembro');
      if (mb && otros.some(function (x) { return !x.miembroId && normalNombre(x.nombre) === normalNombre(mb.nombre); })) throw TesoError(mb.nombre + ' ya está en este grupo como no miembro: edítalo y enlázalo a su ficha en vez de agregarlo otra vez');
      var now = env.now();
      var d = {
        tipo: tipo, miembroId: miembroId, nombre: mb ? '' : nombre, celular: String(p.celular || '').trim().slice(0, 30),
        notas: String(p.notas || '').trim().slice(0, 300), activo: p.activo === undefined ? true : !!p.activo, actualizadoEn: now
      };
      var creado = p.fecha && isDate(p.fecha) && p.fecha >= '2000-01-01' && p.fecha <= env.today() ? p.fecha : now;
      var r = actual ? update('PersonasHogar', actual.id, d) : insert('PersonasHogar', Object.assign(d, { id: uid(), grupoId: grupoId, creadoEn: creado }));
      return Object.assign({}, r, { nombre: nombre, esMiembro: !!mb, celular: mb ? (mb.celular || r.celular) : r.celular, activo: toBool(r.activo) });
    }
    function deletePersonaHogar(user, p) {
      var x = find('PersonasHogar', p.id);
      if (!x) throw TesoError('Esa persona ya no está en el grupo');
      exigirGrupo(user, x.grupoId);
      if (user.rol === 'discipulado' && x.miembroId) throw TesoError('Los miembros del grupo los quita la secretaría o el pastor', 'FORBIDDEN');
      var vino = all('AsistenciasHogar').some(function (a) { return a.grupoId === x.grupoId && String(a.presentes || '').split(',').indexOf(x.id) >= 0; });
      if (vino) throw TesoError('Tiene asistencias registradas: márcala como inactiva en vez de quitarla');
      remove('PersonasHogar', x.id);
      return { id: x.id };
    }
    function saveAsistenciaHogar(user, p) {
      var actual = p.id ? find('AsistenciasHogar', p.id) : null;
      if (p.id && !actual) throw TesoError('Esa asistencia ya no existe');
      var grupoId = actual ? actual.grupoId : String(p.grupoId || '');
      if (!find('GruposHogar', grupoId)) throw TesoError('Elige el grupo');
      exigirGrupo(user, grupoId);
      var fecha = String(p.fecha || '').trim();
      if (!isDate(fecha) || fecha > env.today() || fecha < '2000-01-01') throw TesoError('Elige una fecha válida (no futura ni anterior a 2000)');
      var actividad = String(p.actividad || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Discipulado';
      var clave = normalNombre(actividad);
      var otra = all('AsistenciasHogar').some(function (a) { return a.grupoId === grupoId && a.fecha === fecha && normalNombre(a.actividad) === clave && a.id !== (actual && actual.id); });
      if (otra) throw TesoError('Ya hay una asistencia de ' + actividad + ' el ' + fecha.split('-').reverse().join('-') + ': ábrela en la lista para editarla');
      var del = {};
      all('PersonasHogar').forEach(function (x) { if (x.grupoId === grupoId) del[x.id] = true; });
      var vistos = {}, presentes = [];
      (Array.isArray(p.presentes) ? p.presentes : []).map(String).forEach(function (id) { if (del[id] && !vistos[id]) { vistos[id] = true; presentes.push(id); } });
      if (actual) String(actual.presentes || '').split(',').forEach(function (id) { if (id && !del[id] && !vistos[id]) { vistos[id] = true; presentes.push(id); } });
      if (!presentes.length) throw TesoError('Marca al menos a una persona presente');
      var now = env.now();
      var d = { fecha: fecha, actividad: actividad, notas: String(p.notas || '').trim().slice(0, 300), presentes: presentes.join(','), actualizadoEn: now };
      return actual ? update('AsistenciasHogar', actual.id, d) : insert('AsistenciasHogar', Object.assign(d, { id: uid(), grupoId: grupoId, creadoPor: user.id, creadoEn: now }));
    }
    function deleteAsistenciaHogar(user, p) {
      var a = find('AsistenciasHogar', p.id);
      if (!a) throw TesoError('Esa asistencia ya no existe');
      exigirGrupo(user, a.grupoId);
      remove('AsistenciasHogar', p.id);
      return { id: p.id };
    }

    // ---------------- Asistencia ----------------
    // Personas que se pueden marcar: miembros (todos, con su estado), integrantes de ministerios que no son
    // miembros (sin repetir el mismo nombre en dos ministerios) y visitas
    // sinContactoIntegrantes: para la secretaría, que no debe recibir el contacto de los listados de los ministerios
    function inactivoEsteAnio(m) { return !!m && String(m.aniosInactivo || '').split(',').indexOf(env.today().slice(0, 4)) >= 0; }
    function personasAsistencia(sinContactoIntegrantes) {
      var mins = {};
      all('Ministerios').forEach(function (m) { mins[m.id] = m.nombre; });
      var miembros = {};
      var integ = all('Integrantes');
      // un integrante enlazado a su ficha es la misma persona: sus asistencias como "i:" cuentan para el miembro
      var alias = {};
      var existe = {};
      all('Miembros').forEach(function (m) { existe[m.id] = true; });
      var agregarAlias = function (mid, id) { (alias[mid] = alias[mid] || []).push(id); };
      var mbPorNombre = {};
      all('Miembros').forEach(function (m) { if (!mbPorNombre[normalNombre(m.nombre)]) mbPorNombre[normalNombre(m.nombre)] = m.id; });
      integ.forEach(function (i) {
        if (i.miembroId && existe[i.miembroId]) agregarAlias(i.miembroId, 'i:' + i.id);
        // cónyuge de un integrante-matrimonio: enlazado a su ficha, o escrito con el mismo nombre de un miembro
        // (p. ej. tras unir fichas): es esa persona, sus asistencias como "i2:" cuentan para el miembro
        var n2 = String(i.nombre2 || '').trim();
        if (i.miembroId2 && existe[i.miembroId2]) agregarAlias(i.miembroId2, 'i2:' + i.id);
        else if (n2 && mbPorNombre[normalNombre(n2)]) agregarAlias(mbPorNombre[normalNombre(n2)], 'i2:' + i.id);
      });
      var out = all('Miembros').map(function (m) {
        miembros[m.id] = true;
        // sin "Miembro desde", cuenta desde que se registró (si vino antes, la página cuenta desde su primera asistencia)
        return { id: 'm:' + m.id, tipo: 'miembro', nombre: m.nombre, activo: m.estado === 'activo' && !inactivoEsteAnio(m), terceraEdad: m.estado === 'activo' && m.terceraEdad === 'si', desde: m.fechaIngreso || String(m.creadoEn || '').slice(0, 10), celular: m.celular || '', ministerios: [], alias: alias[m.id] || [] };
      });
      var porNombre = {};
      integ.forEach(function (i) {
        if (i.miembroId && miembros[i.miembroId]) return; // ya está como miembro
        var k = normalNombre(i.nombre);
        var ya = porNombre[k];
        if (ya) {
          if (mins[i.ministerioId] && ya.ministerios.indexOf(mins[i.ministerioId]) < 0) ya.ministerios.push(mins[i.ministerioId]);
          if (toBool(i.activo)) ya.activo = true;
          return;
        }
        var r = { id: 'i:' + i.id, tipo: 'integrante', nombre: i.nombre, activo: toBool(i.activo), desde: String(i.creadoEn || '').slice(0, 10), celular: sinContactoIntegrantes ? '' : (i.celular || ''), ministerios: mins[i.ministerioId] ? [mins[i.ministerioId]] : [] };
        porNombre[k] = r; out.push(r);
      });
      // cónyuge escrito (no miembro) de un integrante-matrimonio: es otra persona en la asistencia de cultos
      integ.forEach(function (i) {
        var n2 = String(i.nombre2 || '').trim();
        if (!n2 || (i.miembroId2 && miembros[i.miembroId2]) || mbPorNombre[normalNombre(n2)]) return;
        var k2 = normalNombre(n2);
        var ya2 = porNombre[k2];
        if (ya2) { if (toBool(i.activo)) ya2.activo = true; return; }
        var r2 = { id: 'i2:' + i.id, tipo: 'integrante', nombre: n2, activo: toBool(i.activo), desde: String(i.creadoEn || '').slice(0, 10), celular: '', ministerios: mins[i.ministerioId] ? [mins[i.ministerioId]] : [] };
        porNombre[k2] = r2; out.push(r2);
      });
      all('Visitas').forEach(function (v) {
        out.push({ id: 'v:' + v.id, tipo: 'visita', nombre: v.nombre, activo: toBool(v.activo), desde: String(v.creadoEn || '').slice(0, 10), celular: v.celular || '', ministerios: [], notas: v.notas || '' });
      });
      return out;
    }
    function saveAsistencia(user, p) {
      var fecha = String(p.fecha || '').trim();
      if (!isDate(fecha) || fecha > env.today() || fecha < '2000-01-01') throw TesoError('Elige una fecha válida (no futura ni anterior a 2000)');
      var actividad = String(p.actividad || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!actividad) throw TesoError('Elige la actividad (culto, escuela dominical u otra)');
      var actual = p.id ? find('Asistencias', p.id) : null;
      if (p.id && !actual) throw TesoError('Esa asistencia ya no existe');
      var clave = normalNombre(actividad);
      var otra = all('Asistencias').filter(function (a) { return a.fecha === fecha && normalNombre(a.actividad) === clave && a.id !== (actual && actual.id); })[0];
      if (otra) throw TesoError('Ya hay una asistencia de ' + actividad + ' el ' + fecha.split('-').reverse().join('-') + ': ábrela en la lista para editarla');
      // id válido → id de la persona (el de un integrante enlazado se guarda como el del miembro)
      var canon = {};
      personasAsistencia().forEach(function (x) { canon[x.id] = x.id; (x.alias || []).forEach(function (a) { canon[a] = x.id; }); });
      var vistos = {};
      var presentes = [];
      (Array.isArray(p.presentes) ? p.presentes : []).map(String).forEach(function (id) {
        var c = canon[id];
        if (!c || vistos[c]) return;
        vistos[c] = true; presentes.push(c);
      });
      // al corregir una reunión, se conservan los presentes que ya no están en la lista (personas eliminadas)
      if (actual) String(actual.presentes || '').split(',').forEach(function (id) {
        if (id && !canon[id] && !vistos[id]) { vistos[id] = true; presentes.push(id); }
      });
      if (!presentes.length) throw TesoError('Marca al menos a una persona presente');
      var now = env.now();
      var d = { fecha: fecha, actividad: actividad, notas: String(p.notas || '').trim().slice(0, 300), presentes: presentes.join(','), actualizadoEn: now };
      return actual ? update('Asistencias', actual.id, d) : insert('Asistencias', Object.assign(d, { id: uid(), creadoPor: user.id, creadoEn: now }));
    }
    function deleteAsistencia(user, p) {
      if (!find('Asistencias', p.id)) throw TesoError('Esa asistencia ya no existe');
      remove('Asistencias', p.id);
      return { id: p.id };
    }
    function saveVisita(user, p) {
      var nombre = String(p.nombre || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!nombre) throw TesoError('Escribe el nombre de la visita');
      var actual = p.id ? find('Visitas', p.id) : null;
      if (p.id && !actual) throw TesoError('Esa visita ya no existe');
      var now = env.now();
      var d = { nombre: nombre, celular: String(p.celular || '').trim().slice(0, 30), notas: String(p.notas || '').trim().slice(0, 300), activo: p.activo === undefined ? true : !!p.activo, actualizadoEn: now };
      var creado = p.fecha && isDate(p.fecha) && p.fecha >= '2000-01-01' && p.fecha <= env.today() ? p.fecha : now;
      return actual ? update('Visitas', actual.id, d) : insert('Visitas', Object.assign(d, { id: uid(), creadoEn: creado }));
    }
    // Solo se elimina una visita que nunca vino (si vino, se marca inactiva y se conserva su historial)
    function deleteVisita(user, p) {
      var v = find('Visitas', p.id);
      if (!v) throw TesoError('Esa visita ya no existe');
      var id = 'v:' + v.id;
      var vino = all('Asistencias').some(function (a) { return String(a.presentes || '').split(',').indexOf(id) >= 0; });
      if (vino) throw TesoError(v.nombre + ' tiene asistencias registradas: márcala como inactiva en vez de eliminarla');
      remove('Visitas', v.id);
      return { id: v.id };
    }

    // Asistencia de un ministerio: la toma su líder (o tesorería) con los integrantes de su listado
    function saveAsistenciaMinisterio(user, p) {
      var actual = p.id ? find('AsistenciasMinisterios', p.id) : null;
      if (p.id && !actual) throw TesoError('Esa asistencia ya no existe');
      if (ASIST_MIN.indexOf(user.rol) < 0 && !lideraMin(user, actual ? actual.ministerioId : p.ministerioId)) throw TesoError('No tienes permiso', 'FORBIDDEN');
      var m = ministerioConActividades(user, actual ? actual.ministerioId : p.ministerioId);
      if (actual && actual.ministerioId !== m.id) throw TesoError('No tienes permiso', 'FORBIDDEN');
      var fecha = String(p.fecha || '').trim();
      if (!isDate(fecha) || fecha > env.today() || fecha < '2000-01-01') throw TesoError('Elige una fecha válida (no futura ni anterior a 2000)');
      var actividad = String(p.actividad || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!actividad) throw TesoError('Elige la reunión o actividad');
      var clave = normalNombre(actividad);
      var otra = all('AsistenciasMinisterios').some(function (a) { return a.ministerioId === m.id && a.fecha === fecha && normalNombre(a.actividad) === clave && a.id !== (actual && actual.id); });
      if (otra) throw TesoError('Ya hay una asistencia de ' + actividad + ' el ' + fecha.split('-').reverse().join('-') + ': ábrela en la lista para editarla');
      var integ = {};
      all('Integrantes').forEach(function (i) { if (i.ministerioId === m.id) integ[i.id] = true; });
      var vistos = {};
      var presentes = [];
      (Array.isArray(p.presentes) ? p.presentes : []).map(String).forEach(function (id) {
        if (!integ[id] || vistos[id]) return;
        vistos[id] = true; presentes.push(id);
      });
      // al corregir, se conservan los presentes que ya no están en el listado (integrantes eliminados)
      if (actual) String(actual.presentes || '').split(',').forEach(function (id) {
        if (id && !integ[id] && !vistos[id]) { vistos[id] = true; presentes.push(id); }
      });
      if (!presentes.length) throw TesoError('Marca al menos a una persona presente');
      var now = env.now();
      var d = { fecha: fecha, actividad: actividad, notas: String(p.notas || '').trim().slice(0, 300), presentes: presentes.join(','), actualizadoEn: now };
      return actual ? update('AsistenciasMinisterios', actual.id, d) : insert('AsistenciasMinisterios', Object.assign(d, { id: uid(), ministerioId: m.id, creadoPor: user.id, creadoEn: now }));
    }
    function deleteAsistenciaMinisterio(user, p) {
      var a = find('AsistenciasMinisterios', p.id);
      if (!a) throw TesoError('Esa asistencia ya no existe');
      if (ASIST_MIN.indexOf(user.rol) < 0 && !lideraMin(user, a.ministerioId)) throw TesoError('No tienes permiso', 'FORBIDDEN');
      ministerioConActividades(user, a.ministerioId, true);
      remove('AsistenciasMinisterios', a.id);
      return { id: a.id };
    }

    // ---------------- Helpers de dominio ----------------
    function getMinisterio(id) {
      var m = find('Ministerios', id);
      if (!m) throw TesoError('Ministerio no encontrado');
      return m;
    }
    function ministerioDelLider(user, mid) {
      var ids = idsMinisterios(user);
      if (!ids.length) throw TesoError('Tu usuario no tiene un ministerio asignado. Habla con el tesorero.');
      mid = String(mid || '');
      if (mid && ids.indexOf(mid) < 0) throw TesoError('No tienes permiso', 'FORBIDDEN');
      if (!mid) {
        if (ids.length > 1) throw TesoError('Indica en cuál de tus ministerios');
        mid = ids[0];
      }
      return mid;
    }
    function ministerioDe(user, p) {
      if (esAdmin(user)) return getMinisterio(p.ministerioId);
      return getMinisterio(ministerioDelLider(user, p.ministerioId));
    }
    function rendicion(mid, mes) {
      return all('Rendiciones').filter(function (r) { return r.ministerioId === mid && r.mes === mes; })[0] || null;
    }
    function estadoRendicion(mid, mes) { var r = rendicion(mid, mes); return r ? r.estado : 'abierta'; }
    function tesoreriaSobre(user, mid) { return esAdmin(user) && !lideraMin(user, mid); }
    function puedeEditarMes(user, mid, mes) {
      // quien lidera el ministerio (aunque sea tesorero) no puede cambiar un mes ya confirmado o aprobado
      if (tesoreriaSobre(user, mid)) return true;
      var e = estadoRendicion(mid, mes);
      return e === 'abierta' || e === 'observada';
    }
    function exigirEditable(user, mid, mes) {
      if (!puedeEditarMes(user, mid, mes)) {
        throw TesoError('La rendición de ' + labelMes(mes) + ' ya fue enviada o aprobada; no se puede modificar.');
      }
    }
    function validarMov(p, ambito, permitirReservada) {
      var tipo = p.tipo;
      if (tipo !== 'ingreso' && tipo !== 'gasto') throw TesoError('Tipo de movimiento inválido');
      if (!isDate(p.fecha)) throw TesoError('Fecha inválida');
      if (p.fecha > env.today()) throw TesoError('La fecha no puede ser futura');
      if (p.fecha < '2000-01-01') throw TesoError('Fecha inválida');
      var monto = Math.round(Number(p.monto));
      if (!(monto > 0)) throw TesoError('El monto debe ser mayor a 0');
      if (monto > MAX_MONTO) throw TesoError('El monto es demasiado grande (máx. $1.000.000.000)');
      var cat = String(p.categoria || '').trim();
      if (!cat) throw TesoError('Selecciona una categoría');
      if (cat === RESERVADAS[ambito] && !permitirReservada) throw TesoError('La categoría "' + cat + '" se registra automáticamente al transferir el ítem.');
      if (ambito === 'ministerio' && cat === CUOTA && !permitirReservada) throw TesoError('Las cuotas se registran desde la actividad (Actividades → registrar pago).');
      if (ambito === 'ministerio' && cat === APORTE) throw TesoError('La categoría "' + APORTE + '" se registra automáticamente cuando tesorería transfiere al ministerio.');
      if (ambito === 'ministerio' && cat === SALDO_INICIAL && !permitirReservada) throw TesoError('La categoría "' + SALDO_INICIAL + '" solo se crea al importar el historial del ministerio.');
      return { fecha: p.fecha, tipo: tipo, categoria: cat, descripcion: String(p.descripcion || '').trim().slice(0, 300), monto: monto };
    }
    // ---------------- Presupuestos ----------------
    // Ministerio: presupuesto mensual fijo que define el tesorero (independiente del ítem).
    // Lo gastado en el mes no puede superarlo. 0 = sin límite.
    function presupuestoMinisterio(m, mes, excluirId) {
      var gastado = 0;
      all('MovimientosMinisterios').forEach(function (x) {
        if (x.ministerioId === m.id && x.mes === mes && x.id !== excluirId && x.tipo === 'gasto') gastado += x.monto;
      });
      var limite = m.presupuestoMensual || 0;
      return { limite: limite, gastado: gastado, disponible: limite - gastado };
    }
    function exigirPresupuestoMinisterio(m, mes, monto, excluirId) {
      var b = presupuestoMinisterio(m, mes, excluirId);
      if (!b.limite) return;
      if (b.gastado + monto > b.limite) {
        throw TesoError('Este gasto supera el presupuesto de ' + m.nombre + ' para ' + labelMes(mes) + '. ' +
          'Presupuesto: ' + pesos(b.limite) + ' · ' + (excluirId ? 'otros gastos del mes' : 'ya gastado') + ': ' + pesos(b.gastado) + ' · disponible: ' + pesos(Math.max(0, b.disponible)) +
          '. Si es necesario, el tesorero puede ajustar el presupuesto del ministerio.', 'PRESUPUESTO');
      }
    }
    // Tesorería general: un presupuesto fijo mensual para TODOS sus gastos
    // (incluye las transferencias de ítems a los ministerios). 0 = sin límite.
    // Lo de las actividades no cuenta: llevan sus propias cuentas (ver cerrarActividad)
    function presupuestoGeneral(mes, excluirId) {
      var limite = presupuestoVigente(config().presupuestosGenerales, 0, mes);
      var gastado = 0;
      all('MovimientosGenerales').forEach(function (x) {
        if (x.mes === mes && x.tipo === 'gasto' && x.id !== excluirId && !x.actividadId) gastado += x.monto;
      });
      return { limite: limite, gastado: gastado, disponible: limite - gastado };
    }
    function exigirPresupuestoGeneral(mes, monto, excluirId) {
      var b = presupuestoGeneral(mes, excluirId);
      if (!b.limite) return;
      if (b.gastado + monto > b.limite) {
        throw TesoError('Este gasto supera el presupuesto mensual de la tesorería general para ' + labelMes(mes) + '. ' +
          'Presupuesto: ' + pesos(b.limite) + ' · ' + (excluirId ? 'otros gastos del mes' : 'ya gastado') + ': ' + pesos(b.gastado) + ' · disponible: ' + pesos(Math.max(0, b.disponible)) +
          '. Si el gasto es necesario, el tesorero debe ajustar el presupuesto en Configuración → Presupuesto.', 'PRESUPUESTO');
      }
    }

    var MIMES_ARCHIVO = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'application/pdf'];
    function guardarArchivo(archivo, carpeta) {
      if (!archivo || !archivo.base64) return '';
      if (archivo.base64.length > MAX_ARCHIVO_B64) throw TesoError('El archivo es demasiado grande (máx. 8 MB)');
      // solo tipos exactos (un tipo "image/…" inventado podría colar contenido al mostrarlo)
      var mime = String(archivo.mime || '').toLowerCase().trim();
      if (MIMES_ARCHIVO.indexOf(mime) < 0) throw TesoError('Solo se aceptan fotos (JPG, PNG, WEBP, HEIC) o PDF');
      return files.save({ nombre: String(archivo.nombre || 'boleta'), mime: mime, base64: archivo.base64, carpeta: carpeta });
    }
    function borrarArchivo(id) { if (id) { try { files.remove(id); } catch (e) { /* ignorar */ } } }

    // ---------------- Movimientos de ministerios ----------------
    function addMovMinisterio(user, p) {
      var m = ministerioDe(user, p);
      var d = validarMov(p, 'ministerio');
      var mes = d.fecha.slice(0, 7);
      exigirEditable(user, m.id, mes);
      if (d.tipo === 'gasto') exigirPresupuestoMinisterio(m, mes, d.monto);
      var actividadId = actividadValida(m.id, p.actividadId);
      var archivoId = guardarArchivo(p.archivo, ['Boletas ministerios', m.nombre, mes]);
      var now = env.now();
      return insert('MovimientosMinisterios', Object.assign(d, {
        id: uid(), ministerioId: m.id, mes: mes, archivoId: archivoId, origen: 'manual', creadoPor: user.id, creadoEn: now, actualizadoEn: now, actividadId: actividadId
      }));
    }
    function movMinisterioPropio(user, id, paraBorrar) {
      var mov = find('MovimientosMinisterios', id);
      if (!mov) throw TesoError('Movimiento no encontrado');
      if (!esAdmin(user) && idsMinisterios(user).indexOf(mov.ministerioId) < 0) throw TesoError('No tienes permiso', 'FORBIDDEN');
      // Si el ministerio ya no usa actividades, una cuota se puede quitar desde Finanzas (no editar)
      if (mov.origen === 'cuota' && paraBorrar && getMinisterio(mov.ministerioId).actividades !== 'si') return mov;
      if (mov.origen === 'cuota') throw TesoError('Esta cuota se administra desde su actividad: ahí puedes anular el pago.');
      if (mov.origen === 'aporte') throw TesoError('Este ingreso es una transferencia de la tesorería general; si hubo un error, anúlala desde Tesorería (botón Anular en el movimiento).');
      if (mov.origen === 'transferencia') throw TesoError('El ítem mensual se registra al transferirlo; si hubo un error, anúlalo desde el panel de rendición del ministerio (botón Anular).');
      if (!tesoreriaSobre(user, mov.ministerioId) && (mov.categoria === SALDO_INICIAL || transferenciaDeMov(mov.id))) {
        throw TesoError('El saldo inicial y los ítems recibidos solo los puede corregir el tesorero.', 'FORBIDDEN');
      }
      return mov;
    }
    // Transferencia registrada para un movimiento de ministerio (ítems importados como transferidos)
    function transferenciaDeMov(movId) {
      return all('Transferencias').filter(function (t) { return t.movMinisterioId === movId; })[0] || null;
    }
    // El tope de presupuesto se exige solo si la edición aumenta lo gastado del mes
    function aumentaGasto(mov, d, mes) {
      return d.tipo === 'gasto' && (mov.tipo !== 'gasto' || mes !== mov.mes || d.monto > mov.monto);
    }
    function updateMovMinisterio(user, p) {
      var mov = movMinisterioPropio(user, p.id);
      // El tesorero puede corregir el saldo inicial o un ítem importado sin cambiarles la categoría
      var reservadaPropia = tesoreriaSobre(user, mov.ministerioId) && String(p.categoria || '').trim() === mov.categoria;
      var d = validarMov(p, 'ministerio', reservadaPropia);
      var mes = d.fecha.slice(0, 7);
      exigirEditable(user, mov.ministerioId, mov.mes);
      exigirEditable(user, mov.ministerioId, mes);
      var m = getMinisterio(mov.ministerioId);
      if (aumentaGasto(mov, d, mes)) exigirPresupuestoMinisterio(m, mes, d.monto, mov.id);
      var t = transferenciaDeMov(mov.id);
      if (t) {
        if (d.tipo !== 'ingreso' || d.categoria !== RESERVADAS.ministerio) throw TesoError('Este movimiento es un ítem recibido: solo se puede corregir su monto o su fecha dentro del mismo mes.');
        if (mes !== mov.mes) throw TesoError('El ítem recibido debe quedar en ' + labelMes(mov.mes) + '.');
        update('Transferencias', t.id, { monto: d.monto, fecha: d.fecha });
      }
      var archivoId = mov.archivoId;
      if (p.archivo && p.archivo.base64) {
        var nuevo = guardarArchivo(p.archivo, ['Boletas ministerios', m.nombre, mes]);
        borrarArchivo(archivoId);
        archivoId = nuevo;
      } else if (p.quitarArchivo) {
        borrarArchivo(archivoId);
        archivoId = '';
      }
      var actividadId = p.actividadId === undefined ? mov.actividadId : actividadValida(mov.ministerioId, p.actividadId);
      return update('MovimientosMinisterios', mov.id, Object.assign(d, { mes: mes, archivoId: archivoId, actualizadoEn: env.now(), actividadId: actividadId }));
    }
    function deleteMovMinisterio(user, p) {
      var mov = movMinisterioPropio(user, p.id, true);
      exigirEditable(user, mov.ministerioId, mov.mes);
      var t = transferenciaDeMov(mov.id);
      borrarArchivo(mov.archivoId);
      remove('MovimientosMinisterios', mov.id);
      // cuota borrada: la inscripción queda pendiente de pago
      if (mov.origen === 'cuota' && mov.refId && find('Inscripciones', mov.refId)) {
        update('Inscripciones', mov.refId, { pagoMonto: 0, fechaPago: '', movId: '', actualizadoEn: env.now() });
      }
      // Un ítem importado borrado deja de contar como transferido (se puede volver a transferir)
      if (t) remove('Transferencias', t.id);
      return { id: mov.id };
    }

    // ---------------- Integrantes y actividades de un ministerio ----------------
    function miembrosEnlace() {
      return all('Miembros').filter(function (m) { return m.estado === 'activo'; })
        .map(function (m) { return { id: m.id, nombre: m.nombre, conyugeId: m.conyugeId || '' }; });
    }
    // Un integrante enlazado a un miembro toma sus datos de la ficha de Miembros (no se registra dos veces)
    // Integrante enlazado: nombre, contacto y fecha de nacimiento vienen de su ficha de Miembros (también para
    // el líder, solo de los integrantes de su propio listado). soloNombre: solo el nombre.
    function vistaIntegrantes(lista, soloNombre) {
      var mb = {};
      all('Miembros').forEach(function (m) { mb[m.id] = m; });
      return lista.map(function (i) {
        var m = i.miembroId && mb[i.miembroId];
        // cónyuge (ministerio por matrimonio): de su ficha si es miembro, o el nombre escrito
        var m2 = i.miembroId2 && mb[i.miembroId2];
        var n2 = m2 ? m2.nombre : String(i.nombre2 || '');
        var pareja = function (n1) { return n2 ? n1 + ' y ' + n2 : n1; };
        var extra = { nombreBase: i.nombre, nombre2: n2, conyugeEsMiembro: !!m2, esMatrimonio: !!n2,
          // para la asistencia: tercera edad (sin alertas de ausencia) y año en curso marcado como inactivo
          terceraEdad: !!m && m.estado === 'activo' && m.terceraEdad === 'si', inactivoAnio: inactivoEsteAnio(m) };
        if (!m) return Object.assign({}, i, extra, { nombre: pareja(i.nombre), esMiembro: false });
        if (soloNombre) return Object.assign({}, i, extra, { nombre: pareja(m.nombre), esMiembro: true });
        return Object.assign({}, i, extra, {
          nombre: pareja(m.nombre), celular: m.celular || i.celular, email: m.email || i.email,
          fechaNacimiento: m.fechaNacimiento || i.fechaNacimiento, esMiembro: true,
          // datos que faltan en su ficha de Miembros (el líder puede completarlos)
          faltan: ['celular', 'email', 'fechaNacimiento'].filter(function (k) { return !m[k]; })
        });
      });
    }
    function nombreIntegrante(it) { return vistaIntegrantes([it])[0].nombre; }
    // aunqueDesactivado: para deshacer pagos de un ministerio al que se le quitó el listado (no se crean cosas nuevas)
    function ministerioConActividades(user, mid, aunqueDesactivado) {
      if (!esAdmin(user)) mid = ministerioDelLider(user, mid);
      var m = getMinisterio(mid);
      if (m.actividades !== 'si' && !aunqueDesactivado) throw TesoError('Este ministerio no tiene habilitado el listado de integrantes y actividades. Se activa en Configuración → Ministerios.');
      return m;
    }
    function actividadValida(mid, aid) {
      aid = String(aid || '');
      if (!aid) return '';
      var a = find('Actividades', aid);
      if (!a || a.ministerioId !== mid) throw TesoError('Actividad no encontrada');
      return aid;
    }
    function saveIntegrante(user, p) {
      var actual = p.id ? find('Integrantes', p.id) : null;
      if (p.id && !actual) throw TesoError('Integrante no encontrado');
      var m = ministerioConActividades(user, actual ? actual.ministerioId : p.ministerioId);
      // Solo quien ve el registro de Miembros (tesorería) puede enlazar a un integrante con su ficha;
      // el líder conserva el enlace que ya tenía
      var admin = esAdmin(user);
      var miembroId = admin ? String(p.miembroId || '') : (actual ? String(actual.miembroId || '') : '');
      var mb = null;
      if (miembroId) {
        mb = find('Miembros', miembroId);
        // ficha eliminada: el integrante queda sin enlace en vez de bloquearse
        if (!mb && actual && miembroId === actual.miembroId) miembroId = '';
        else if (!mb) throw TesoError('Ese miembro no está en el registro de la iglesia');
      }
      var enLista = function (mid) { return all('Integrantes').some(function (i) { return i.ministerioId === m.id && (i.miembroId === mid || i.miembroId2 === mid) && (!actual || i.id !== actual.id); }); };
      if (mb && enLista(miembroId)) throw TesoError(mb.nombre + ' ya está en el listado');
      // cónyuge (solo en un ministerio por matrimonio)
      var miembroId2 = '', nombre2 = '';
      if (m.porMatrimonio === 'si') {
        miembroId2 = admin ? String(p.miembroId2 || '') : (actual ? String(actual.miembroId2 || '') : '');
        var mb2 = miembroId2 ? find('Miembros', miembroId2) : null;
        if (miembroId2 && !mb2) { if (actual && miembroId2 === actual.miembroId2) miembroId2 = ''; else throw TesoError('El cónyuge no está en el registro de la iglesia'); }
        if (mb2 && miembroId2 === miembroId) throw TesoError('Elige a dos personas distintas');
        if (mb2 && enLista(miembroId2)) throw TesoError(mb2.nombre + ' ya está en el listado');
        nombre2 = mb2 ? '' : String(p.nombre2 === undefined ? (actual ? actual.nombre2 || '' : '') : p.nombre2).replace(/\s+/g, ' ').trim().slice(0, 80);
      }
      var nombre = String(p.nombre || '').replace(/\s+/g, ' ').trim();
      if (!nombre && mb) nombre = mb.nombre;
      if (!nombre && actual) nombre = actual.nombre;
      if (!nombre) throw TesoError('Escribe el nombre');
      if (nombre.length > 80) throw TesoError('El nombre es demasiado largo');
      var fn = String(p.fechaNacimiento || '').trim();
      if (fn && (!isDate(fn) || fn > env.today() || fn < '1900-01-01')) throw TesoError('Fecha de nacimiento inválida');
      var email = String(p.email || '').trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw TesoError('El correo no parece válido');
      var now = env.now();
      var celular = String(p.celular || '').trim().slice(0, 30);
      // enlazado a su ficha: los datos propios que no vengan se conservan como respaldo
      if (mb && actual) {
        if (!celular) celular = actual.celular || '';
        if (!email) email = actual.email || '';
        if (!fn) fn = actual.fechaNacimiento || '';
        if (!String(p.nombre || '').trim()) nombre = actual.nombre || nombre;
      }
      var d = {
        ministerioId: m.id, nombre: nombre, celular: celular, email: email.slice(0, 120),
        fechaNacimiento: fn, miembroId: miembroId, miembroId2: miembroId2, nombre2: nombre2, notas: String(p.notas || '').trim().slice(0, 300),
        activo: p.activo === undefined ? (actual ? actual.activo : true) : toBool(p.activo), actualizadoEn: now
      };
      if (mb && p.completar && typeof p.completar === 'object') {
        var cm = String(p.completar.email || '').trim(), cf = String(p.completar.fechaNacimiento || '').trim();
        if (cm && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cm)) throw TesoError('El correo no parece válido');
        if (cf && (!isDate(cf) || cf > env.today() || cf < '1900-01-01')) throw TesoError('Fecha de nacimiento inválida');
      }
      var r = actual ? update('Integrantes', actual.id, d) : insert('Integrantes', Object.assign(d, { id: uid(), creadoEn: now }));
      // Completar la ficha de Miembros: solo los datos que estén vacíos (los que ya tiene no se cambian)
      if (mb && p.completar && typeof p.completar === 'object') {
        var c = p.completar, patch = {};
        var cCel = String(c.celular || '').trim().slice(0, 30);
        var cMail = String(c.email || '').trim();
        var cFn = String(c.fechaNacimiento || '').trim();
        if (cCel && !mb.celular) patch.celular = cCel;
        if (cMail && !mb.email) patch.email = cMail.slice(0, 120);
        if (cFn && !mb.fechaNacimiento) patch.fechaNacimiento = cFn;
        if (Object.keys(patch).length) { patch.actualizadoEn = now; update('Miembros', mb.id, patch); }
      }
      return vistaIntegrantes([r])[0];
    }
    // Agrega de una vez al listado del ministerio a varios miembros de la iglesia (quedan enlazados a su ficha).
    // Si ya hay en el listado una persona sin enlazar con el mismo nombre (única), se enlaza en vez de duplicarla.
    function agregarMiembrosIntegrantes(user, p) {
      var m = ministerioConActividades(user, p.ministerioId);
      var ids = (p.miembroIds || []).map(String);
      if (!ids.length) throw TesoError('Elige al menos un miembro');
      if (ids.length > 300) throw TesoError('Demasiados a la vez');
      var lista = all('Integrantes').filter(function (i) { return i.ministerioId === m.id; });
      var enlazado = {};
      lista.forEach(function (i) { if (i.miembroId) enlazado[i.miembroId] = true; if (i.miembroId2) enlazado[i.miembroId2] = true; });
      var now = env.now(), agregados = 0, enlazados = 0, omitidos = 0, vistos = {};
      var porMatrimonio = m.porMatrimonio === 'si';
      ids.forEach(function (mid) {
        if (vistos[mid]) return;
        vistos[mid] = true;
        var mb = find('Miembros', mid);
        if (!mb || enlazado[mid]) { omitidos++; return; }
        // ministerio por matrimonio: el miembro y su cónyuge activo quedan como un solo integrante
        if (porMatrimonio) {
          var cy = mb.conyugeId && find('Miembros', mb.conyugeId);
          var conCy = cy && cy.estado === 'activo' && cy.conyugeId === mb.id && !enlazado[cy.id];
          var mismoN = lista.filter(function (i) { return !(i.miembroId && find('Miembros', i.miembroId)) && (normalNombre(i.nombre) === normalNombre(mb.nombre) || (conCy && normalNombre(i.nombre) === normalNombre(cy.nombre))); });
          if (mismoN.length === 1) {
            var ex = mismoN[0];
            var patchE = { miembroId: mid, activo: true, actualizadoEn: now };
            if (conCy && !ex.miembroId2) { patchE.miembroId2 = cy.id; patchE.nombre2 = ''; }
            update('Integrantes', ex.id, patchE);
            Object.assign(ex, patchE);
            enlazados++;
          } else {
            lista.push(insert('Integrantes', { id: uid(), ministerioId: m.id, nombre: mb.nombre, celular: '', email: '', fechaNacimiento: '', miembroId: mid, miembroId2: conCy ? cy.id : '', nombre2: '', notas: '', activo: true, creadoEn: now, actualizadoEn: now }));
            agregados++;
          }
          enlazado[mid] = true;
          if (conCy) { enlazado[cy.id] = true; vistos[cy.id] = true; }
          return;
        }
        var clave = normalNombre(mb.nombre);
        var mismos = lista.filter(function (i) { return normalNombre(i.nombre) === clave && !(i.miembroId && find('Miembros', i.miembroId)); });
        if (mismos.length === 1) {
          var it = mismos[0];
          update('Integrantes', it.id, { miembroId: mid, activo: true, actualizadoEn: now });
          it.miembroId = mid;
          enlazados++;
        } else {
          var nuevo = insert('Integrantes', { id: uid(), ministerioId: m.id, nombre: mb.nombre, celular: '', email: '', fechaNacimiento: '', miembroId: mid, notas: '', activo: true, creadoEn: now, actualizadoEn: now });
          lista.push(nuevo);
          agregados++;
        }
        enlazado[mid] = true;
      });
      return { agregados: agregados, enlazados: enlazados, omitidos: omitidos };
    }
    // Reuniones de la asistencia general donde está una persona ("m:<id>", "i:<id>" o "v:<id>")
    function asistenciasCon(pid) {
      return all('Asistencias').filter(function (a) { return String(a.presentes || '').split(',').indexOf(pid) >= 0; });
    }
    function reemplazarPresente(asis, de, a) {
      asis.forEach(function (x) {
        var ids = String(x.presentes || '').split(',').filter(Boolean).map(function (id) { return id === de ? a : id; });
        var unicos = ids.filter(function (id, k) { return ids.indexOf(id) === k; });
        update('Asistencias', x.id, { presentes: unicos.join(','), actualizadoEn: env.now() });
      });
    }
    function deleteIntegrante(user, p) {
      var it = find('Integrantes', p.id);
      if (!it) throw TesoError('Integrante no encontrado');
      ministerioConActividades(user, it.ministerioId);
      var ins = all('Inscripciones').filter(function (x) { return x.integranteId === it.id; });
      if (ins.some(function (x) { return x.movId; })) throw TesoError('Tiene cuotas pagadas en actividades: márcalo como inactivo en vez de eliminarlo.');
      var vino = all('AsistenciasMinisterios').some(function (a) { return a.ministerioId === it.ministerioId && String(a.presentes || '').split(',').indexOf(it.id) >= 0; });
      if (vino) throw TesoError('Tiene asistencias registradas: márcalo como inactivo en vez de eliminarlo.');
      // Asistencia de cultos: si está enlazado a su ficha, sus asistencias pasan al miembro; si no, no se elimina
      var mbEnl = it.miembroId && find('Miembros', it.miembroId);
      var conCultos = asistenciasCon('i:' + it.id);
      if (conCultos.length && !mbEnl) throw TesoError('Tiene asistencias registradas en los cultos: márcalo como inactivo en vez de eliminarlo.');
      if (asistenciasCon('i2:' + it.id).length) throw TesoError('Su cónyuge tiene asistencias registradas en los cultos: márcalo como inactivo en vez de eliminarlo.');
      if (conCultos.length) reemplazarPresente(conCultos, 'i:' + it.id, 'm:' + mbEnl.id);
      ins.forEach(function (x) { remove('Inscripciones', x.id); });
      remove('Integrantes', it.id);
      return { id: it.id };
    }
    function actividadDe(user, id, aunqueDesactivado) {
      var a = find('Actividades', id);
      if (!a) throw TesoError('Actividad no encontrada');
      // actividad de la tesorería general: solo tesorería / pastor / administración
      if (!a.ministerioId) { if (!esAdmin(user)) throw TesoError('No tienes permiso para esta acción', 'FORBIDDEN'); return a; }
      ministerioConActividades(user, a.ministerioId, aunqueDesactivado);
      return a;
    }
    function saveActividad(user, p) {
      var actual = p.id ? find('Actividades', p.id) : null;
      if (p.id && !actual) throw TesoError('Actividad no encontrada');
      var general = actual ? !actual.ministerioId : toBool(p.general);
      if (general && !esAdmin(user)) throw TesoError('No tienes permiso para esta acción', 'FORBIDDEN');
      var m = general ? { id: '' } : ministerioConActividades(user, actual ? actual.ministerioId : p.ministerioId);
      var nombre = String(p.nombre || '').replace(/\s+/g, ' ').trim();
      if (!nombre) throw TesoError('Escribe el nombre de la actividad');
      if (nombre.length > 80) throw TesoError('El nombre es demasiado largo');
      // cerrada: solo se corrigen el nombre y la descripción (lo que cambia cuotas exige reabrirla)
      if (actual && general && actual.estado === 'cerrada') {
        var res = resultadoDeActividad(actual.id);
        if (res && nombre !== actual.nombre) update('MovimientosGenerales', res.id, { descripcion: textoResultado(res.tipo, nombre), actualizadoEn: env.now() });
        return update('Actividades', actual.id, { nombre: nombre, descripcion: String(p.descripcion || '').trim().slice(0, 300), actualizadoEn: env.now() });
      }
      if (!isDate(p.fecha) || p.fecha < '2000-01-01') throw TesoError('Fecha de la actividad inválida');
      // hasta dos años hacia adelante (evita fechas como el año 9999)
      var tope = (Number(env.today().slice(0, 4)) + 2) + env.today().slice(4);
      if (p.fecha > tope) throw TesoError('La fecha de la actividad es demasiado lejana (máximo dos años hacia adelante)');
      var cuota = Math.round(Number(p.cuota) || 0);
      if (cuota < 0 || cuota > MAX_MONTO) throw TesoError('Cuota inválida');
      // niños: pagan la cuota de adulto, salvo que la actividad tenga otra cuota para ellos (0 = gratis)
      var ninosDistinta = general && (toBool(p.ninosDistinta) || p.ninosDistinta === 'si') ? 'si' : '';
      var cuotaNinos = ninosDistinta ? Math.round(Number(p.cuotaNinos) || 0) : 0;
      if (cuotaNinos < 0 || cuotaNinos > MAX_MONTO) throw TesoError('Cuota de niños inválida');
      // actividad de varios días (paseo, retiro…): fecha de término y cobro por partes (noches, comidas u otras),
      // cada parte con su precio y, si se quiere, otro precio para niños. Cada inscrito marca a cuáles asiste.
      var fechaFin = '', partesTxt = '';
      if (general && Array.isArray(p.partes) && p.partes.length) {
        fechaFin = isDate(p.fechaFin) ? p.fechaFin : '';
        if (fechaFin && fechaFin < p.fecha) throw TesoError('La fecha de término debe ser igual o posterior a la de inicio');
        if (fechaFin && fechaFin > tope) throw TesoError('La fecha de término es demasiado lejana');
        if (p.partes.length > 90) throw TesoError('Demasiadas partes (máximo 90): la actividad puede durar hasta 15 días');
        var vistos = {};
        var partes = p.partes.map(function (x, i) {
          var id = String(x.id || ('p' + i)).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20) || ('p' + i);
          if (vistos[id]) id = id + '_' + i;
          vistos[id] = 1;
          var nom = String(x.nombre || '').replace(/\s+/g, ' ').trim().slice(0, 60);
          if (!nom) throw TesoError('Cada parte necesita un nombre');
          var precio = Math.round(Number(x.precio) || 0);
          if (precio < 0 || precio > MAX_MONTO) throw TesoError('Precio inválido en ' + nom);
          var pn = x.precioNino === '' || x.precioNino === null || x.precioNino === undefined ? null : Math.round(Number(x.precioNino) || 0);
          if (pn !== null && (pn < 0 || pn > MAX_MONTO)) throw TesoError('Precio de niños inválido en ' + nom);
          return { id: id, nombre: nom, tipo: String(x.tipo || '').slice(0, 12), fecha: isDate(x.fecha) ? x.fecha : '', precio: precio, precioNino: pn };
        });
        partesTxt = JSON.stringify(partes);
        cuota = 0; ninosDistinta = ''; cuotaNinos = 0;
      }
      var now = env.now();
      var d = {
        ministerioId: m.id, nombre: nombre, fecha: p.fecha, cuota: cuota, descripcion: String(p.descripcion || '').trim().slice(0, 300),
        // las de la tesorería general se cierran y reabren con cerrarActividad y reabrirActividad
        estado: general ? (actual ? actual.estado : 'abierta') : p.estado === 'cerrada' ? 'cerrada' : 'abierta', ninosDistinta: ninosDistinta, cuotaNinos: cuotaNinos, fechaFin: fechaFin, partes: partesTxt, actualizadoEn: now
      };
      if (actual) {
        var previa = Object.assign({}, actual);
        var guardada = update('Actividades', actual.id, d);
        // cuántos de los que ya pagaron quedaron fuera de lo que se agregó (para avisarlo en la página)
        return Object.assign({}, guardada, { pagadosFuera: partesTxt ? ajustarAsistencia(previa, guardada, now) : 0 });
      }
      return insert('Actividades', Object.assign(d, { id: uid(), creadoPor: user.id, creadoEn: now }));
    }
    function sumarDias(f, n) { var x = new Date(f + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
    // Días que se corrió la actividad (0 = no es un traslado): misma duración en otra fecha, o fechas que no se tocan
    // con las anteriores. Misma regla que corrimiento en js/views/actividadesGeneral.js
    function corrimiento(desde0, hasta0, desde1, hasta1) {
      var dias = function (x, y) { return Math.round((new Date(y + 'T12:00:00Z') - new Date(x + 'T12:00:00Z')) / 864e5); };
      var dif = dias(desde0, desde1);
      if (!dif) return 0;
      return dias(desde0, hasta0) === dias(desde1, hasta1) || desde1 > hasta0 || hasta1 < desde0 ? dif : 0;
    }
    // Al editar las partes o las fechas, cada inscrito conserva su asistencia:
    // - si la actividad se trasladó, sus partes pasan a las mismas de las fechas nuevas;
    // - quien ya pagó (con sus cargas) solo queda en las partes nuevas si no le sube la cuota;
    // - un cobro "por el día" nuevo no se suma los días en que la persona ya no iba a nada.
    function ajustarAsistencia(antes, ahora, now) {
      var viejas = partesDe(antes), partes = partesDe(ahora);
      if (!viejas.length) return 0; // antes era de un día con cuota única: todos van a todo y se ve si a alguien le falta
      var dif = corrimiento(antes.fecha, antes.fechaFin || antes.fecha, ahora.fecha, ahora.fechaFin || ahora.fecha);
      var idNuevo = {}, conocidas = {};
      viejas.forEach(function (v) {
        var fechaN = v.fecha ? sumarDias(v.fecha, dif) : '';
        var n = dif && v.fecha ? partes.filter(function (x) { return x.tipo === v.tipo && x.fecha === fechaN; })[0] : partes.filter(function (x) { return x.id === v.id; })[0];
        if (n) { idNuevo[v.id] = n.id; conocidas[n.id] = 1; }
      });
      var nuevas = partes.filter(function (x) { return !conocidas[x.id]; });
      if (!dif && !nuevas.length) return 0;
      var lista = all('Inscripciones').filter(function (x) { return x.actividadId === ahora.id; });
      var sinDe = {}, conNuevas = {};
      lista.forEach(function (x) {
        var sinAntes = String(x.sinPartes || '').split(',').filter(Boolean);
        // sin traslado se dejan también las partes que ya no están, por si se vuelven a poner
        var sin = sinAntes.map(function (id) { return idNuevo[id] || (dif ? '' : id); }).filter(Boolean);
        sinDe[x.id] = sin;
        var iba = viejas.some(function (v) { return sinAntes.indexOf(v.id) < 0; });
        conNuevas[x.id] = sin.concat(nuevas.filter(function (n) {
          if (sin.indexOf(n.id) >= 0) return false;
          if (!iba) return true; // quien no iba a nada sigue sin ir
          if (n.tipo !== 'dia' || !n.fecha || alojaEnDia(partes, sin, n.fecha)) return false;
          var otras = partes.filter(function (y) { return y.fecha === n.fecha && y.tipo !== 'dia' && y.tipo !== 'noche'; });
          // un día sin comidas (p. ej. el de llegada) se cobra solo a quien va a todas las demás
          var falta = function (y) { return sin.indexOf(y.id) >= 0; };
          return otras.length ? otras.every(falta) : partes.some(function (y) { return y.fecha && y.tipo !== 'dia' && y.tipo !== 'noche' && falta(y); });
        }).map(function (n) { return n.id; }));
      });
      var fuera = 0;
      var totalCon = function (x, sines) {
        var como = function (h) { return Object.assign({}, h, { sinPartes: sines[h.id].join(',') }); };
        return cuotaPersona(ahora, como(x)) + cuotaCargas(ahora, como(x)) + lista.filter(function (h) { return h.cargoDe === x.id; }).reduce(function (s, h) { return s + cuotaPersona(ahora, como(h)) + cuotaCargas(ahora, como(h)); }, 0);
      };
      lista.filter(function (x) { return x.movId; }).forEach(function (x) {
        var grupo = [x].concat(lista.filter(function (h) { return h.cargoDe === x.id; }));
        var sinNuevas = {};
        grupo.forEach(function (h) { sinNuevas[h.id] = sinDe[h.id].concat(nuevas.map(function (n) { return n.id; }).filter(function (id) { return sinDe[h.id].indexOf(id) < 0; })); });
        if (totalCon(x, conNuevas) <= Math.max(Number(x.pagoMonto) || 0, totalCon(x, sinNuevas))) return;
        grupo.forEach(function (h) { conNuevas[h.id] = sinNuevas[h.id]; });
        fuera++;
      });
      lista.forEach(function (x) {
        var txt = conNuevas[x.id].join(',');
        if (txt !== String(x.sinPartes || '')) update('Inscripciones', x.id, { sinPartes: txt, actualizadoEn: now });
      });
      return fuera;
    }
    // Cuentas de una actividad de la tesorería general: sus cuotas, ingresos y gastos van aparte de la caja y del
    // presupuesto. Al cerrarla entra a la caja un solo movimiento (origen "actividad") con el resultado, a favor o en
    // contra; al reabrirla, ese movimiento se quita. La página separa los movimientos en separarActividades (js/calc.js)
    function resultadoDeActividad(aid) {
      return all('MovimientosGenerales').filter(function (x) { return x.origen === 'actividad' && x.refId === aid; })[0] || null;
    }
    function exigirCuentasAbiertas(aid) {
      var a = aid ? find('Actividades', aid) : null;
      if (a && a.estado === 'cerrada') throw TesoError('La actividad está cerrada: reábrela para cambiar sus inscritos, cuotas, pagos o gastos.');
    }
    function textoResultado(tipo, nombre) { return (tipo === 'gasto' ? 'Saldo en contra de ' : 'Saldo a favor de ') + nombre; }
    function cerrarActividad(user, p) {
      var a = actividadDe(user, p.id);
      if (a.ministerioId) throw TesoError('Solo en las actividades de la tesorería general');
      if (a.estado === 'cerrada') throw TesoError('La actividad ya está cerrada');
      var fecha = p.fecha || env.today();
      if (!isDate(fecha)) throw TesoError('Fecha inválida');
      if (fecha > env.today()) throw TesoError('La fecha no puede ser futura');
      var movs = all('MovimientosGenerales').filter(function (x) { return x.actividadId === a.id; });
      if (movs.some(function (x) { return x.fecha > fecha; })) throw TesoError('Hay pagos o gastos posteriores a esa fecha: elige una fecha igual o posterior al último');
      // lo anterior a la fecha del saldo inicial ya está incluido en ese saldo: no se vuelve a sumar a la caja
      var desde = config().fechaSaldoInicial || '';
      if (desde && fecha < desde) throw TesoError('Elige una fecha desde el ' + desde.split('-').reverse().join('-') + ', que es la del saldo inicial de la caja');
      var neto = movs.filter(function (x) { return !desde || x.fecha >= desde; }).reduce(function (s, x) { return s + (x.tipo === 'ingreso' ? 1 : -1) * (Number(x.monto) || 0); }, 0);
      var now = env.now(), tipo = neto < 0 ? 'gasto' : 'ingreso';
      if (neto) insert('MovimientosGenerales', {
        id: uid(), fecha: fecha, mes: fecha.slice(0, 7), tipo: tipo, categoria: CUOTA_GENERAL, grupo: grupoDe(tipo, CUOTA_GENERAL),
        descripcion: textoResultado(tipo, a.nombre), monto: Math.abs(neto), medio: '', archivoId: '', ministerioId: '',
        origen: 'actividad', refId: a.id, actividadId: a.id, creadoPor: user.id, creadoEn: now, actualizadoEn: now
      });
      update('Actividades', a.id, { estado: 'cerrada', actualizadoEn: now });
      return { id: a.id, resultado: neto };
    }
    function reabrirActividad(user, p) {
      var a = actividadDe(user, p.id);
      if (a.ministerioId) throw TesoError('Solo en las actividades de la tesorería general');
      if (a.estado !== 'cerrada') throw TesoError('La actividad ya está abierta');
      var res = resultadoDeActividad(a.id);
      if (res) remove('MovimientosGenerales', res.id);
      update('Actividades', a.id, { estado: 'abierta', actualizadoEn: env.now() });
      return { id: a.id };
    }
    function deleteActividad(user, p) {
      var a = actividadDe(user, p.id);
      var movs = all(a.ministerioId ? 'MovimientosMinisterios' : 'MovimientosGenerales').filter(function (x) { return x.actividadId === a.id; });
      if (movs.length && !a.ministerioId && a.estado === 'cerrada') throw TesoError('La actividad está cerrada y tiene pagos o gastos: reábrela, anula los pagos y elimina los gastos antes de borrarla.');
      if (movs.length) throw TesoError('La actividad tiene pagos o gastos registrados. Anula los pagos y elimina los gastos antes de borrarla.');
      all('Inscripciones').forEach(function (x) { if (x.actividadId === a.id) remove('Inscripciones', x.id); });
      remove('Actividades', a.id);
      return { id: a.id };
    }
    // Deja como confirmados exactamente a los integrantes indicados (no se puede quitar a quien ya pagó)
    function setConfirmados(user, p) {
      var a = actividadDe(user, p.actividadId);
      if (!a.ministerioId) return setConfirmadosGeneral(a, p);
      var ids = {};
      (p.integranteIds || []).forEach(function (id) { ids[String(id)] = 1; });
      var integ = {};
      all('Integrantes').forEach(function (i) { if (i.ministerioId === a.ministerioId) integ[i.id] = i; });
      Object.keys(ids).forEach(function (id) { if (!integ[id]) throw TesoError('Integrante no encontrado en el listado'); });
      var existentes = all('Inscripciones').filter(function (x) { return x.actividadId === a.id; });
      // Primero se valida todo: si alguien que ya pagó quedaría fuera, no se cambia nada
      var pagadoFuera = existentes.filter(function (x) { return !ids[x.integranteId] && x.movId; })[0];
      if (pagadoFuera) throw TesoError(nombreIntegrante(integ[pagadoFuera.integranteId] || { nombre: 'Un integrante' }) + ' ya pagó su cuota: anula el pago antes de quitarlo de la actividad.');
      var ya = {};
      existentes.forEach(function (x) {
        ya[x.integranteId] = 1;
        if (!ids[x.integranteId]) remove('Inscripciones', x.id);
      });
      var now = env.now();
      var nuevos = Object.keys(ids).filter(function (id) { return !ya[id]; }).map(function (id) {
        return { id: uid(), actividadId: a.id, integranteId: id, pagoMonto: 0, fechaPago: '', movId: '', creadoEn: now, actualizadoEn: now };
      });
      if (nuevos.length) insertMany('Inscripciones', nuevos);
      return { confirmados: Object.keys(ids).length };
    }
    // Actividad de la tesorería general: los confirmados son miembros de la iglesia
    function setConfirmadosGeneral(a, p) {
      exigirCuentasAbiertas(a.id);
      var ids = {};
      (p.miembroIds || []).forEach(function (id) { ids[String(id)] = 1; });
      Object.keys(ids).forEach(function (id) { if (!find('Miembros', id)) throw TesoError('Hay un miembro que ya no está en el registro'); });
      var todos = all('Inscripciones').filter(function (x) { return x.actividadId === a.id; });
      var existentes = todos.filter(function (x) { return x.miembroId; });
      var pagadoFuera = existentes.filter(function (x) { return !ids[x.miembroId] && x.movId; })[0];
      if (pagadoFuera) { var mb = find('Miembros', pagadoFuera.miembroId); throw TesoError((mb ? mb.nombre : 'Un miembro') + ' ya pagó su cuota: anula el pago antes de quitarlo de la actividad.'); }
      var ya = {};
      existentes.forEach(function (x) {
        ya[x.miembroId] = 1;
        if (!ids[x.miembroId]) {
          remove('Inscripciones', x.id);
          todos.forEach(function (h) { if (h.cargoDe === x.id) update('Inscripciones', h.id, { cargoDe: '', actualizadoEn: env.now() }); });
        }
      });
      var now = env.now();
      // cargas sin nombre al confirmar: { miembroId: { adultos, ninos } }
      var cargas = p.cargas && typeof p.cargas === 'object' ? p.cargas : {};
      var cant = function (mid, k) { var v = Math.round(Number((cargas[mid] || {})[k]) || 0); if (v < 0 || v > 20) throw TesoError('Cantidad de cargas inválida (máximo 20)'); return v; };
      var nuevos = Object.keys(ids).filter(function (id) { return !ya[id]; }).map(function (id) {
        return { id: uid(), actividadId: a.id, integranteId: '', miembroId: id, pagoMonto: 0, fechaPago: '', movId: '', cargasAdultos: cant(id, 'adultos'), cargasNinos: cant(id, 'ninos'), creadoEn: now, actualizadoEn: now };
      });
      existentes.forEach(function (x) {
        if (!ids[x.miembroId] || !cargas[x.miembroId] || x.cargoDe) return;
        var ad = cant(x.miembroId, 'adultos'), ni = cant(x.miembroId, 'ninos');
        if (ad === (Number(x.cargasAdultos) || 0) && ni === (Number(x.cargasNinos) || 0)) return;
        if (x.movId) { var mbc = find('Miembros', x.miembroId); throw TesoError((mbc ? mbc.nombre : 'Un miembro') + ' ya pagó su cuota: anula el pago antes de cambiar sus cargas.'); }
        update('Inscripciones', x.id, { cargasAdultos: ad, cargasNinos: ni, actualizadoEn: now });
      });
      if (nuevos.length) insertMany('Inscripciones', nuevos);
      return { confirmados: Object.keys(ids).length };
    }
    // El pago de la cuota entra como ingreso del ministerio en la fecha en que se recibió
    // (en una actividad de la tesorería general, como ingreso "Actividades" de la tesorería)
    function registrarPagoCuota(user, p) {
      var ins = find('Inscripciones', p.inscripcionId);
      if (!ins) throw TesoError('Inscripción no encontrada');
      var a = actividadDe(user, ins.actividadId);
      var pagadoAntes = Number(ins.pagoMonto) || 0;
      // pago en partes (solo tesorería general): lo que falta entra como otro ingreso de la misma inscripción
      var resto = !a.ministerioId && !!ins.movId && toBool(p.resto);
      if (ins.movId && !resto) throw TesoError('Ya tiene su cuota pagada. Si hubo un error, anula el pago y regístralo de nuevo.');
      if (!a.ministerioId) {
        exigirCuentasAbiertas(a.id);
        // el responsable ya no existe (dato antiguo): paga su propia cuota
        if (ins.cargoDe && !find('Inscripciones', ins.cargoDe)) ins = update('Inscripciones', ins.id, { cargoDe: '' });
        if (ins.cargoDe) throw TesoError('Esta persona está a cargo de un adulto: su cuota se paga junto con la de ese adulto.');
        var mbG = find('Miembros', ins.miembroId);
        var cargas = all('Inscripciones').filter(function (h) { return h.actividadId === a.id && h.cargoDe === ins.id; });
        var falta = cuotaTotalInscripcion(a, ins) - (resto ? pagadoAntes : 0);
        if (resto && falta <= 0) throw TesoError('Ya pagó toda su cuota');
        if (resto && Math.round(Number(p.monto) || 0) > falta) throw TesoError('Le falta pagar ' + pesos(falta) + ': el monto no puede ser mayor');
        var montoG = p.monto === undefined || p.monto === '' ? falta : p.monto;
        var nomG = mbG ? mbG.nombre : (ins.nombre || '');
        var nCargas = cargas.reduce(function (s, h) { return s + 1 + (Number(h.cargasAdultos) || 0) + (Number(h.cargasNinos) || 0); }, 0) + (Number(ins.cargasAdultos) || 0) + (Number(ins.cargasNinos) || 0);
        var dg = datosGeneral({ tipo: 'ingreso', fecha: p.fecha, monto: montoG, medio: p.medio || 'Efectivo', categoria: CUOTA_GENERAL, descripcion: (resto ? 'Resto de la cuota ' : 'Cuota ') + a.nombre + (nomG ? ' · ' + nomG : '') + (nCargas ? ' (+' + nCargas + ' a su cargo)' : '') });
        var nowG = env.now();
        var movG = insert('MovimientosGenerales', Object.assign(dg, { id: uid(), archivoId: '', origen: 'cuota', refId: ins.id, actividadId: a.id, creadoPor: user.id, creadoEn: nowG, actualizadoEn: nowG }));
        return update('Inscripciones', ins.id, { pagoMonto: dg.monto + (resto ? pagadoAntes : 0), fechaPago: dg.fecha, movId: resto ? ins.movId : movG.id, actualizadoEn: nowG });
      }
      var it = find('Integrantes', ins.integranteId);
      var nombre = it ? nombreIntegrante(it) : '';
      var monto = p.monto === undefined || p.monto === '' ? a.cuota : p.monto;
      var d = validarMov({ tipo: 'ingreso', fecha: p.fecha, monto: monto, categoria: CUOTA, descripcion: 'Cuota ' + a.nombre + (nombre ? ' · ' + nombre : '') }, 'ministerio', true);
      var mes = d.fecha.slice(0, 7);
      exigirEditable(user, a.ministerioId, mes);
      var now = env.now();
      var mov = insert('MovimientosMinisterios', Object.assign(d, {
        id: uid(), ministerioId: a.ministerioId, mes: mes, archivoId: '', origen: 'cuota', refId: ins.id, creadoPor: user.id, creadoEn: now, actualizadoEn: now, actividadId: a.id
      }));
      return update('Inscripciones', ins.id, { pagoMonto: d.monto, fechaPago: d.fecha, movId: mov.id, actualizadoEn: now });
    }
    // cuota de una persona en una actividad general (niño: cuota de niños si la actividad la tiene) y la de sus cargas
    function partesDe(a) { try { var l = JSON.parse(a.partes || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
    // "por el día (sin alojar)": se cobra cada día solo a quien no aloja, o sea, a quien no duerme ahí ni la noche
    // anterior ni la de ese mismo día (misma regla que seCobra en js/views/actividadesGeneral.js)
    function alojaEnDia(partes, sin, dia) {
      var antes = new Date(dia + 'T12:00:00Z'); antes.setUTCDate(antes.getUTCDate() - 1);
      var previa = antes.toISOString().slice(0, 10);
      return partes.some(function (x) { return x.tipo === 'noche' && (x.fecha === dia || x.fecha === previa) && sin.indexOf(x.id) < 0; });
    }
    function cuotaPersona(a, ins) {
      var partes = partesDe(a);
      if (partes.length) {
        // por partes: suma de las partes a las que asiste (por defecto, todas)
        var sin = String(ins.sinPartes || '').split(',');
        return partes.reduce(function (s, x) {
          if (sin.indexOf(x.id) >= 0) return s;
          if (x.tipo === 'dia' && x.fecha && alojaEnDia(partes, sin, x.fecha)) return s;
          return s + (ins.nino === 'si' && x.precioNino !== null && x.precioNino !== undefined ? x.precioNino : x.precio);
        }, 0);
      }
      return ins.nino === 'si' && a.ninosDistinta === 'si' ? (a.cuotaNinos || 0) : (a.cuota || 0);
    }
    // cargas sin nombre (cantidad de adultos y de niños a cargo de un miembro): pagan lo mismo que él (las mismas
    // partes, si la actividad es de varios días), los niños con su precio de niños
    function cuotaCargas(a, ins) {
      var ad = Number(ins.cargasAdultos) || 0, ni = Number(ins.cargasNinos) || 0;
      if (!ad && !ni) return 0;
      return ad * cuotaPersona(a, Object.assign({}, ins, { nino: '' })) + ni * cuotaPersona(a, Object.assign({}, ins, { nino: 'si' }));
    }
    function cuotaTotalInscripcion(a, ins) {
      return cuotaPersona(a, ins) + cuotaCargas(a, ins) + all('Inscripciones').filter(function (h) { return h.actividadId === a.id && h.cargoDe === ins.id; })
        .reduce(function (s, h) { return s + cuotaPersona(a, h) + cuotaCargas(a, h); }, 0);
    }
    // Inscrito en una actividad de la tesorería general: alguien que no es miembro (solo el nombre), si es niño
    // y a cargo de qué adulto inscrito (su cuota se suma a la de ese adulto)
    function saveInscripcionGeneral(user, p) {
      var a = actividadDe(user, p.actividadId);
      if (a.ministerioId) throw TesoError('Solo en las actividades de la tesorería general');
      exigirCuentasAbiertas(a.id);
      var actual = p.id ? find('Inscripciones', p.id) : null;
      if (p.id && (!actual || actual.actividadId !== a.id)) throw TesoError('Inscripción no encontrada');
      var nombre = String(p.nombre || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!actual && !nombre) throw TesoError('Escribe el nombre');
      if (actual && !actual.miembroId && !nombre) throw TesoError('Escribe el nombre');
      var nino = toBool(p.nino) || p.nino === 'si' ? 'si' : '';
      var cargoDe = String(p.cargoDe || '');
      // el responsable ya no existe (dato antiguo): queda pagando su propia cuota
      if (cargoDe && actual && actual.cargoDe === cargoDe && !find('Inscripciones', cargoDe)) cargoDe = '';
      var mismos = all('Inscripciones').filter(function (x) { return x.actividadId === a.id; });
      if (cargoDe) {
        var adulto = mismos.filter(function (x) { return x.id === cargoDe; })[0];
        if (!adulto) throw TesoError('El adulto elegido no está inscrito en la actividad');
        // invitados de un inscrito (miembro o no): un grupo con su propia asistencia, cuya cuota paga ese inscrito.
        // La fila cuenta como una persona y las demás van en cargasAdultos y cargasNinos
        if (actual && adulto.id === actual.id) throw TesoError('Una persona no puede quedar a su propio cargo');
        if (adulto.cargoDe) throw TesoError('Elige a un adulto que no esté a cargo de otra persona');
        if (adulto.movId && !(actual && actual.cargoDe === cargoDe)) throw TesoError('Ese adulto ya pagó su cuota: anula su pago antes de agregarle cargas');
        if (adulto.movId && actual && nino !== String(actual.nino || '')) throw TesoError('La cuota ya está pagada: anula el pago antes de cambiar si es niño');
        if (actual && mismos.some(function (x) { return x.cargoDe === actual.id; })) throw TesoError('Esta persona tiene cargas a su nombre: no puede quedar a cargo de otro');
      }
      if (actual && actual.movId && (cargoDe || nino !== String(actual.nino || ''))) throw TesoError('Ya pagó su cuota: anula el pago antes de cambiar si es niño o quién lo tiene a cargo');
      if (actual && actual.cargoDe && actual.cargoDe !== cargoDe) {
        var antes = mismos.filter(function (x) { return x.id === actual.cargoDe; })[0];
        if (antes && antes.movId) throw TesoError('El adulto que lo tenía a cargo ya pagó: anula ese pago antes de cambiarlo');
      }
      // partes a las que NO asiste (actividad de varios días)
      var sinPartes = actual ? String(actual.sinPartes || '') : '';
      if (p.sinPartes !== undefined) {
        var validas = partesDe(a).map(function (x) { return x.id; });
        sinPartes = (Array.isArray(p.sinPartes) ? p.sinPartes : String(p.sinPartes || '').split(',')).map(String).filter(function (id) { return validas.indexOf(id) >= 0; }).join(',');
        if (actual && sinPartes !== String(actual.sinPartes || '')) {
          var pagador = actual.movId ? actual : actual.cargoDe ? mismos.filter(function (x) { return x.id === actual.cargoDe; })[0] : null;
          if (pagador && pagador.movId) throw TesoError('La cuota ya está pagada: anula el pago antes de cambiar a qué partes asiste');
        }
      }
      var now = env.now();
      // cargas sin nombre: las puede tener cualquier inscrito, sea o no miembro de la iglesia
      var cAd = actual ? Number(actual.cargasAdultos) || 0 : 0, cNi = actual ? Number(actual.cargasNinos) || 0 : 0;
      if (p.cargasAdultos !== undefined || p.cargasNinos !== undefined) {
        cAd = Math.round(Number(p.cargasAdultos) || 0); cNi = Math.round(Number(p.cargasNinos) || 0);
        if (cAd < 0 || cNi < 0 || cAd > 20 || cNi > 20) throw TesoError('Cantidad de cargas inválida (máximo 20)');
        if (cargoDe && adulto.movId && actual && (cAd !== (Number(actual.cargasAdultos) || 0) || cNi !== (Number(actual.cargasNinos) || 0))) throw TesoError('La cuota ya está pagada: anula el pago antes de cambiar la cantidad de invitados');
        if (actual && actual.movId && (cAd !== (Number(actual.cargasAdultos) || 0) || cNi !== (Number(actual.cargasNinos) || 0))) throw TesoError('Ya pagó su cuota: anula el pago antes de cambiar sus cargas');
      }
      var d = { nino: nino, cargoDe: cargoDe, sinPartes: sinPartes, cargasAdultos: cAd, cargasNinos: cNi, actualizadoEn: now };
      if (!actual || !actual.miembroId) d.nombre = nombre;
      if (actual) return update('Inscripciones', actual.id, d);
      return insert('Inscripciones', Object.assign(d, { id: uid(), actividadId: a.id, integranteId: '', miembroId: '', pagoMonto: 0, fechaPago: '', movId: '', creadoEn: now }));
    }
    function deleteInscripcionGeneral(user, p) {
      var ins = find('Inscripciones', p.id);
      if (!ins) throw TesoError('Inscripción no encontrada');
      var a = actividadDe(user, ins.actividadId);
      if (a.ministerioId) throw TesoError('Solo en las actividades de la tesorería general');
      exigirCuentasAbiertas(a.id);
      if (ins.movId) throw TesoError('Ya pagó su cuota: anula el pago antes de quitarlo');
      var adulto = ins.cargoDe ? find('Inscripciones', ins.cargoDe) : null;
      if (adulto && adulto.movId) throw TesoError('El adulto que lo tiene a cargo ya pagó: anula ese pago antes de quitarlo');
      all('Inscripciones').forEach(function (h) { if (h.cargoDe === ins.id) update('Inscripciones', h.id, { cargoDe: '', actualizadoEn: env.now() }); });
      remove('Inscripciones', ins.id);
      return { id: ins.id };
    }
    function anularPagoCuota(user, p) {
      var ins = find('Inscripciones', p.inscripcionId);
      if (!ins) throw TesoError('Inscripción no encontrada');
      var a = actividadDe(user, ins.actividadId, true);
      if (!ins.movId) throw TesoError('Esta inscripción no tiene un pago registrado');
      if (!a.ministerioId) {
        exigirCuentasAbiertas(a.id);
        // todos sus pagos, si pagó en partes
        all('MovimientosGenerales').filter(function (x) { return x.id === ins.movId || (x.origen === 'cuota' && x.refId === ins.id); }).forEach(function (x) { remove('MovimientosGenerales', x.id); });
        return update('Inscripciones', ins.id, { pagoMonto: 0, fechaPago: '', movId: '', actualizadoEn: env.now() });
      }
      var mov = find('MovimientosMinisterios', ins.movId);
      if (mov) {
        exigirEditable(user, a.ministerioId, mov.mes);
        remove('MovimientosMinisterios', mov.id);
      }
      return update('Inscripciones', ins.id, { pagoMonto: 0, fechaPago: '', movId: '', actualizadoEn: env.now() });
    }

    // ---------------- Rendiciones ----------------
    function upsertRendicion(mid, mes, patch) {
      var r = rendicion(mid, mes);
      if (r) return update('Rendiciones', r.id, patch);
      return insert('Rendiciones', Object.assign({ id: uid(), ministerioId: mid, mes: mes, estado: 'abierta' }, patch));
    }
    function enviarRendicion(user, p) {
      var m = ministerioDe(user, p);
      if (!isMonth(p.mes)) throw TesoError('Mes inválido');
      var e = estadoRendicion(m.id, p.mes);
      if (e === 'enviada') throw TesoError('Esta rendición ya fue enviada y está en revisión.');
      if (e === 'aprobada') throw TesoError('Esta rendición ya fue aprobada.');
      return upsertRendicion(m.id, p.mes, {
        estado: 'enviada', comentarioLider: String(p.comentario || '').slice(0, 500), fechaEnvio: env.now()
      });
    }
    function retirarRendicion(user, p) {
      var m = ministerioDe(user, p);
      if (estadoRendicion(m.id, p.mes) !== 'enviada') throw TesoError('Solo puedes retirar una rendición que esté en revisión.');
      return upsertRendicion(m.id, p.mes, { estado: 'abierta', fechaEnvio: '' });
    }
    function revisarRendicion(user, p) {
      var m = getMinisterio(p.ministerioId);
      if (lideraMin(user, m.id)) throw TesoError('No puedes aprobar ni observar la rendición de un ministerio que lideras: la revisa otro tesorero, el pastor o el administrador.');
      if (!isMonth(p.mes)) throw TesoError('Mes inválido');
      if (p.decision !== 'aprobada' && p.decision !== 'observada') throw TesoError('Decisión inválida');
      var e = estadoRendicion(m.id, p.mes);
      if (p.decision === 'aprobada' && e !== 'enviada' && !p.forzar) {
        throw TesoError('El líder aún no ha confirmado la rendición de ' + labelMes(p.mes) + '.', 'NEEDS_FORCE');
      }
      if (p.decision === 'observada' && !String(p.comentario || '').trim()) throw TesoError('Escribe qué debe corregir el líder.');
      return upsertRendicion(m.id, p.mes, {
        estado: p.decision, comentarioTesorero: String(p.comentario || '').slice(0, 500), fechaRevision: env.now(), revisadoPor: user.id
      });
    }

    // ---------------- Transferencia del ítem ----------------
    function transferirItem(user, p) {
      var m = getMinisterio(p.ministerioId);
      var mes = p.mes;
      if (!isMonth(mes)) throw TesoError('Mes inválido');
      var transf = all('Transferencias');
      if (transf.some(function (t) { return t.ministerioId === m.id && t.mes === mes; })) {
        throw TesoError('El ítem de ' + labelMes(mes) + ' ya fue transferido a ' + m.nombre + '.');
      }
      var monto = Math.round(Number(p.monto !== undefined && p.monto !== '' ? p.monto : m.itemMensual));
      if (!(monto > 0)) throw TesoError('El monto a transferir debe ser mayor a 0');
      if (monto > MAX_MONTO) throw TesoError('El monto es demasiado grande');
      if (!(m.itemMensual > 0)) throw TesoError('Primero define el ítem mensual de ' + m.nombre + ' en Configuración → Ministerios.');
      if (monto > m.itemMensual) throw TesoError('La transferencia no puede superar el ítem mensual de ' + m.nombre + ': ' + pesos(m.itemMensual) + '.', 'PRESUPUESTO');
      var prev = prevMonth(mes);
      if (p.forzar && lideraMin(user, m.id)) throw TesoError('Lideras ' + m.nombre + ': para transferir su ítem, la rendición de ' + labelMes(prev) + ' debe estar aprobada por otra persona de tesorería (otro tesorero, el pastor o el administrador).');
      if (!p.forzar) {
        var tieneHistoria = transf.some(function (t) { return t.ministerioId === m.id && t.mes < mes; }) ||
          all('MovimientosMinisterios').some(function (x) { return x.ministerioId === m.id && x.mes < mes; });
        if (tieneHistoria && estadoRendicion(m.id, prev) !== 'aprobada') {
          throw TesoError('La rendición de ' + labelMes(prev) + ' de ' + m.nombre + ' aún no está aprobada.', 'NEEDS_FORCE');
        }
      }
      var fecha = isDate(p.fecha) && p.fecha <= env.today() ? p.fecha : env.today();
      exigirPresupuestoGeneral(fecha.slice(0, 7), monto);
      var now = env.now();
      var tid = uid(), gid = uid(), mmid = uid();
      insert('MovimientosGenerales', {
        id: gid, fecha: fecha, mes: fecha.slice(0, 7), tipo: 'gasto', categoria: RESERVADAS.general,
        descripcion: 'Ítem ' + labelMes(mes) + ' · ' + m.nombre, monto: monto, medio: 'Transferencia', grupo: grupoDe('gasto', RESERVADAS.general),
        ministerioId: m.id, origen: 'transferencia', refId: tid, creadoPor: user.id, creadoEn: now, actualizadoEn: now
      });
      insert('MovimientosMinisterios', {
        id: mmid, ministerioId: m.id, fecha: fecha, mes: mes, tipo: 'ingreso', categoria: RESERVADAS.ministerio,
        descripcion: 'Ítem mensual ' + labelMes(mes), monto: monto, origen: 'transferencia', refId: tid,
        creadoPor: user.id, creadoEn: now, actualizadoEn: now
      });
      return insert('Transferencias', {
        id: tid, ministerioId: m.id, mes: mes, monto: monto, fecha: fecha, movGeneralId: gid, movMinisterioId: mmid, creadoPor: user.id, creadoEn: now
      });
    }
    function anularTransferencia(user, p) {
      var t = find('Transferencias', p.id);
      if (!t) throw TesoError('Transferencia no encontrada');
      // quien lidera el ministerio (aunque sea tesorero) no anula las transferencias de su propio ministerio
      if (lideraMin(user, t.ministerioId)) throw TesoError('No puedes anular una transferencia de un ministerio que lideras: debe hacerlo otro tesorero, el pastor o el administrador.');
      remove('MovimientosGenerales', t.movGeneralId);
      remove('MovimientosMinisterios', t.movMinisterioId);
      remove('Transferencias', t.id);
      return { id: t.id };
    }

    // ---------------- Transferencia extra a un ministerio ----------------
    // Sale de la tesorería general (gasto "Asignación ministerios") y entra en la caja del ministerio (ingreso "Aporte de tesorería").
    function transferirAMinisterio(user, p) {
      var m = getMinisterio(p.ministerioId);
      if (!toBool(m.activo)) throw TesoError(m.nombre + ' está inactivo.');
      if (lideraMin(user, m.id)) throw TesoError('Lideras ' + m.nombre + ': la transferencia debe registrarla otro tesorero, el pastor o el administrador.');
      if (!isDate(p.fecha)) throw TesoError('Fecha inválida');
      if (p.fecha > env.today()) throw TesoError('La fecha no puede ser futura');
      if (p.fecha < '2000-01-01') throw TesoError('Fecha inválida');
      var monto = Math.round(Number(p.monto));
      if (!(monto > 0)) throw TesoError('El monto debe ser mayor a 0');
      if (monto > MAX_MONTO) throw TesoError('El monto es demasiado grande (máx. $1.000.000.000)');
      var mes = p.fecha.slice(0, 7);
      var e = estadoRendicion(m.id, mes);
      if (e === 'enviada' || e === 'aprobada') throw TesoError('La rendición de ' + labelMes(mes) + ' de ' + m.nombre + ' ya fue ' + (e === 'enviada' ? 'enviada' : 'aprobada') + ': elige una fecha de un mes abierto.');
      exigirPresupuestoGeneral(mes, monto);
      var medio = String(p.medio || '').trim();
      if (MEDIOS.indexOf(medio) < 0) medio = 'Transferencia';
      var motivo = String(p.descripcion || '').trim().slice(0, 200);
      var now = env.now();
      var gid = uid(), mmid = uid();
      insert('MovimientosMinisterios', {
        id: mmid, ministerioId: m.id, fecha: p.fecha, mes: mes, tipo: 'ingreso', categoria: APORTE,
        descripcion: motivo || 'Transferencia de tesorería', monto: monto, origen: 'aporte', refId: gid,
        archivoId: '', creadoPor: user.id, creadoEn: now, actualizadoEn: now
      });
      return insert('MovimientosGenerales', {
        id: gid, fecha: p.fecha, mes: mes, tipo: 'gasto', categoria: RESERVADAS.general,
        descripcion: 'Transferencia a ' + m.nombre + (motivo ? ' · ' + motivo : ''), monto: monto, medio: medio, grupo: grupoDe('gasto', RESERVADAS.general),
        ministerioId: m.id, origen: 'aporte', refId: mmid, creadoPor: user.id, creadoEn: now, actualizadoEn: now
      });
    }
    function anularAporte(user, p) {
      var g = find('MovimientosGenerales', p.id);
      if (!g || g.origen !== 'aporte') throw TesoError('Transferencia no encontrada');
      if (lideraMin(user, g.ministerioId)) throw TesoError('No puedes anular una transferencia a un ministerio que lideras: debe hacerlo otro tesorero, el pastor o el administrador.');
      var mm = g.refId && find('MovimientosMinisterios', g.refId);
      if (mm) {
        var e = estadoRendicion(mm.ministerioId, mm.mes);
        if (e === 'enviada' || e === 'aprobada') throw TesoError('La rendición de ' + labelMes(mm.mes) + ' del ministerio ya fue ' + (e === 'enviada' ? 'enviada' : 'aprobada') + ' con este ingreso: primero debe quedar observada o retirarse.');
        remove('MovimientosMinisterios', mm.id);
      }
      remove('MovimientosGenerales', g.id);
      return { id: g.id };
    }

    // ---------------- Tesorería general ----------------
    function datosGeneral(p, permitirReservada) {
      var d = validarMov(p, 'general', permitirReservada);
      d.grupo = grupoDe(d.tipo, d.categoria);
      var medio = String(p.medio || '').trim();
      d.medio = medio;
      d.mes = d.fecha.slice(0, 7);
      d.ministerioId = p.ministerioId ? String(p.ministerioId) : '';
      return d;
    }
    // Actividad de la tesorería general (ministerioId vacío) a la que se asocia un movimiento
    function actividadGeneralValida(aid) {
      aid = String(aid || '');
      if (!aid) return '';
      var a = find('Actividades', aid);
      if (!a || a.ministerioId) throw TesoError('Actividad no encontrada');
      exigirCuentasAbiertas(aid);
      return aid;
    }
    function addMovGeneral(user, p) {
      var d = datosGeneral(p);
      d.actividadId = actividadGeneralValida(p.actividadId);
      if (d.tipo === 'ingreso' && CAT_DIEZMOS.indexOf(d.categoria) >= 0) throw TesoError('Los diezmos se registran en el apartado Diezmos (así quedan por hermano y entran a la caja).');
      if (d.tipo === 'gasto' && !d.actividadId) exigirPresupuestoGeneral(d.mes, d.monto);
      var now = env.now();
      d.archivoId = guardarArchivo(p.archivo, ['Comprobantes tesorería', d.mes]);
      return insert('MovimientosGenerales', Object.assign(d, { id: uid(), origen: 'manual', creadoPor: user.id, creadoEn: now, actualizadoEn: now }));
    }
    function addMovGeneralLote(user, p) {
      if (!isDate(p.fecha)) throw TesoError('Fecha inválida');
      var items = (p.items || []).filter(function (it) { return Number(it.monto) > 0; });
      if (items.some(function (it) { return CAT_DIEZMOS.indexOf(it.categoria) >= 0; })) throw TesoError('Los diezmos se registran en el apartado Diezmos, no en el culto.');
      if (!items.length) throw TesoError('Ingresa al menos un monto');
      // Validar el detalle por hermano antes de guardar nada
      items.forEach(function (it) {
        if (!it.detalle || !it.detalle.length) return;
        var suma = 0;
        it.detalle.forEach(function (x) {
          if (!find('Miembros', x.miembroId)) throw TesoError('Hay un hermano que ya no está en el registro de miembros');
          suma += Math.round(Number(x.monto) || 0);
        });
        if (suma > Math.round(Number(it.monto))) throw TesoError('El detalle por hermano suma más que el total de ' + it.categoria);
      });
      var now = env.now(), identificados = 0;
      // Todo se valida antes de guardar: si algo falla, no queda un culto a medias
      var preparados = items.map(function (it) {
        var mp = { fecha: p.fecha, tipo: 'ingreso', categoria: it.categoria, monto: it.monto, medio: it.medio || p.medio, descripcion: it.descripcion || p.descripcion };
        datosGeneral(mp);
        var det = (it.detalle || []).filter(function (x) { return Number(x.monto) > 0; }).map(function (x) {
          return datosDiezmo({ miembroId: x.miembroId, conyugeId: x.conyugeId, fecha: p.fecha, monto: x.monto, medio: it.medio || p.medio, notas: 'Culto · ' + (p.descripcion || ''), especial: '' });
        });
        return { mp: mp, det: det };
      });
      var creados = preparados.map(function (x) {
        var mov = addMovGeneral(user, x.mp);
        if (x.det.length) {
          insertMany('Diezmos', x.det.map(function (d) {
            return Object.assign(d, { id: uid(), creadoPor: user.id, creadoEn: now, actualizadoEn: now, movGeneralId: mov.id });
          }));
          identificados += x.det.length;
        }
        return mov;
      });
      return { creados: creados.length, diezmosIdentificados: identificados };
    }
    function movGeneralManual(id, paraBorrar) {
      var mov = find('MovimientosGenerales', id);
      if (!mov) throw TesoError('Movimiento no encontrado');
      if (mov.origen === 'actividad') throw TesoError('Este movimiento es el resultado de una actividad cerrada: para cambiarlo, reabre la actividad (Tesorería → Actividades).');
      exigirCuentasAbiertas(mov.actividadId);
      if (mov.origen === 'aporte') throw TesoError(paraBorrar ? 'Esta es una transferencia a un ministerio: para quitarla usa Anular (el basurero del movimiento en Tesorería), que borra también el ingreso del ministerio.' : 'Esta transferencia a un ministerio no se edita: anúlala (botón Anular) y regístrala de nuevo.');
      if (mov.origen === 'transferencia') throw TesoError('Este movimiento es la transferencia de un ítem; anúlalo desde el detalle del ministerio (botón Anular en el panel de rendición).');
      if (mov.origen === 'diezmo') throw TesoError('Este ingreso corresponde a un diezmo registrado por hermano; corrígelo o elimínalo en el apartado Diezmos.');
      if (mov.origen === 'cuota') throw TesoError('Este ingreso es el pago de una cuota: anúlalo desde la actividad (Tesorería → Actividades).');
      if (mov.origen === 'protemplo') throw TesoError('Este ingreso es el aporte de un hermano comprometido con la ofrenda pro templo: corrígelo o elimínalo en el apartado Pro templo.');
      return mov;
    }
    function diezmosDeMov(movId) {
      return all('Diezmos').filter(function (x) { return x.movGeneralId === movId; });
    }
    function updateMovGeneral(user, p) {
      var mov = movGeneralManual(p.id);
      var d = datosGeneral(p, mov.origen === 'importado');
      d.actividadId = p.actividadId === undefined ? (mov.actividadId || '') : actividadGeneralValida(p.actividadId);
      if (d.tipo === 'ingreso' && CAT_DIEZMOS.indexOf(d.categoria) >= 0 && mov.categoria !== d.categoria) throw TesoError('Los diezmos se registran en el apartado Diezmos (así quedan por hermano y entran a la caja).');
      // Un culto con diezmos por hermano: sigue siendo un ingreso de la misma categoría
      // y no puede quedar por debajo de lo identificado; si cambia la fecha, los diezmos la siguen
      var vinculados = diezmosDeMov(mov.id);
      if (d.actividadId && (vinculados.length || CAT_DIEZMOS.indexOf(d.categoria) >= 0)) throw TesoError('Los diezmos son de la caja de la iglesia: no se pueden pasar a una actividad.');
      if (vinculados.length) {
        var identificado = vinculados.reduce(function (a, x) { return a + (Number(x.monto) || 0); }, 0);
        if (d.tipo !== 'ingreso' || d.categoria !== mov.categoria) {
          throw TesoError('Este ingreso tiene diezmos registrados por hermano: debe seguir siendo un ingreso de "' + mov.categoria + '". Para cambiarlo, primero elimina esos diezmos en el apartado Diezmos.');
        }
        if (d.monto < identificado) {
          throw TesoError('El monto no puede ser menor que lo identificado por hermano (' + pesos(identificado) + '). Corrige primero los diezmos en el apartado Diezmos.');
        }
        if (d.fecha !== mov.fecha) {
          // el diezmo sigue la fecha de entrega; el mes al que corresponde no cambia
          vinculados.forEach(function (x) { update('Diezmos', x.id, { fecha: d.fecha, actualizadoEn: env.now() }); });
        }
      }
      // un gasto que deja de ser de una actividad pasa a contar en el presupuesto
      if (!d.actividadId && mov.origen !== 'importado' && (aumentaGasto(mov, d, d.mes) || (mov.actividadId && d.tipo === 'gasto'))) exigirPresupuestoGeneral(d.mes, d.monto, mov.id);
      var archivoId = mov.archivoId;
      if (p.archivo && p.archivo.base64) {
        var nuevo = guardarArchivo(p.archivo, ['Comprobantes tesorería', d.mes]);
        borrarArchivo(archivoId);
        archivoId = nuevo;
      } else if (p.quitarArchivo) {
        borrarArchivo(archivoId);
        archivoId = '';
      }
      return update('MovimientosGenerales', mov.id, Object.assign(d, { archivoId: archivoId, actualizadoEn: env.now() }));
    }
    function deleteMovGeneral(user, p) {
      var mov = movGeneralManual(p.id, true);
      borrarArchivo(mov.archivoId);
      remove('MovimientosGenerales', mov.id);
      // los diezmos por hermano de ese culto se conservan, sin vínculo
      all('Diezmos').forEach(function (x) { if (x.movGeneralId === mov.id) update('Diezmos', x.id, { movGeneralId: '' }); });
      return { id: mov.id };
    }

    // Importación masiva (p. ej. desde el libro Excel histórico).
    // Cada fila trae un refId único: si ya existe, se omite (no duplica).
    function importarMovimientos(user, p) {
      var items = p.items || [];
      if (!items.length) throw TesoError('No hay movimientos para importar');
      if (items.length > 1500) throw TesoError('Importa como máximo 1500 movimientos por vez');
      var existentes = {};
      all('MovimientosGenerales').forEach(function (m) { existentes[m.id] = 1; if (m.refId) existentes[m.refId] = 1; });
      var now = env.now(), nuevos = [], omitidos = 0;
      items.forEach(function (it, i) {
        var ref = String(it.refId || '');
        if (!ref) throw TesoError('Fila ' + (i + 1) + ': falta el identificador de origen');
        if (existentes[ref] || (it.idOriginal && existentes[it.idOriginal])) { omitidos++; return; }
        var d;
        try { d = datosGeneral(it, true); } catch (e) { throw TesoError('Fila ' + (i + 1) + ' (' + (it.descripcion || '') + '): ' + e.message); }
        existentes[ref] = 1;
        nuevos.push(Object.assign(d, { id: uid(), archivoId: '', origen: 'importado', refId: ref, creadoPor: user.id, creadoEn: now, actualizadoEn: now }));
      });
      if (nuevos.length) insertMany('MovimientosGenerales', nuevos);
      if (p.saldoInicial !== undefined && p.saldoInicial !== null && p.saldoInicial !== '') {
        saveConfig(user, { saldoInicial: p.saldoInicial, fechaSaldoInicial: p.fechaSaldoInicial || '' });
      }
      return { importados: nuevos.length, omitidos: omitidos };
    }

    // Importación del historial de un ministerio (planilla tipo).
    // - No duplica: omite filas cuyo refId o id ya existe.
    // - El saldo inicial se registra como ingreso "Saldo inicial" el último día del año anterior.
    // - Las filas "Ítem mensual" quedan marcadas como transferidas (no se pueden transferir de nuevo).
    // - Los meses importados anteriores al actual quedan con la rendición aprobada.
    function importarMovimientosMinisterio(user, p) {
      var m = getMinisterio(p.ministerioId);
      if (lideraMin(user, m.id)) throw TesoError('Lideras ' + m.nombre + ': su historial lo importa otra persona de tesorería (otro tesorero, el pastor o el administrador).');
      var items = p.items || [];
      if (!items.length && !p.saldoInicial) throw TesoError('No hay movimientos para importar');
      if (items.length > 1500) throw TesoError('Importa como máximo 1500 movimientos por vez');
      var propios = all('MovimientosMinisterios').filter(function (x) { return x.ministerioId === m.id; });
      var existentes = {};
      propios.forEach(function (x) { existentes[x.id] = 1; if (x.refId) existentes[x.refId] = 1; });
      var now = env.now(), nuevos = [], omitidos = 0;
      var agregar = function (it, i) {
        var ref = String(it.refId || '');
        if (!ref) throw TesoError('Fila ' + (i + 1) + ': falta el identificador de origen');
        if (existentes[ref] || (it.idOriginal && existentes[it.idOriginal])) { omitidos++; return; }
        var d;
        try { d = validarMov(it, 'ministerio', true); } catch (e) { throw TesoError('Fila ' + (i + 1) + ' (' + (it.descripcion || '') + '): ' + e.message); }
        existentes[ref] = 1;
        nuevos.push(Object.assign(d, { id: uid(), ministerioId: m.id, mes: d.fecha.slice(0, 7), archivoId: '', origen: 'importado', refId: ref, creadoPor: user.id, creadoEn: now, actualizadoEn: now }));
      };
      var anio = Number(p.anio) || 0;
      var saldo = Math.round(Number(p.saldoInicial) || 0);
      if (saldo > 0 && anio) {
        var antes = propios.some(function (x) { return x.mes < anio + '-01'; });
        if (!antes) agregar({ refId: 'saldo:' + m.id + ':' + anio, fecha: (anio - 1) + '-12-31', tipo: 'ingreso', categoria: SALDO_INICIAL, descripcion: 'Saldo al 1 de enero de ' + anio, monto: saldo }, -1);
      }
      items.forEach(agregar);
      if (nuevos.length) insertMany('MovimientosMinisterios', nuevos);
      // Si lo importado trae el historial del año anterior a un saldo de arrastre importado, ese saldo sobra
      // (se calcula de los movimientos): se quita para no contarlo dos veces.
      var saldosReemplazados = [];
      if (nuevos.length) {
        var todos = propios.concat(nuevos);
        var esSaldo = function (x) { return String(x.refId || '').indexOf('saldo:' + m.id + ':') === 0; };
        var aniosConMovs = {};
        nuevos.forEach(function (x) { if (!esSaldo(x)) aniosConMovs[x.mes.slice(0, 4)] = 1; });
        todos.filter(esSaldo).forEach(function (x) {
          var y = Number(String(x.refId).split(':')[2]);
          if (!y || !aniosConMovs[String(y - 1)]) return;
          var calculado = todos.reduce(function (a, z) { return z.id !== x.id && z.mes < y + '-01' ? a + (z.tipo === 'ingreso' ? z.monto : -z.monto) : a; }, 0);
          remove('MovimientosMinisterios', x.id);
          saldosReemplazados.push({ anio: y, monto: x.monto, calculado: calculado });
        });
      }
      // ítems como transferidos
      var transf = all('Transferencias').filter(function (t) { return t.ministerioId === m.id; });
      var conItem = {};
      transf.forEach(function (t) { conItem[t.mes] = 1; });
      var nuevasT = [];
      nuevos.forEach(function (x) {
        if (x.categoria === RESERVADAS.ministerio && !conItem[x.mes]) {
          conItem[x.mes] = 1;
          nuevasT.push({ id: uid(), ministerioId: m.id, mes: x.mes, monto: x.monto, fecha: x.fecha, movGeneralId: '', movMinisterioId: x.id, creadoPor: user.id, creadoEn: now });
        }
      });
      if (nuevasT.length) insertMany('Transferencias', nuevasT);
      // rendiciones de meses pasados: aprobadas como historial
      var mesActual = env.today().slice(0, 7);
      var rend = {};
      all('Rendiciones').forEach(function (r) { if (r.ministerioId === m.id) rend[r.mes] = 1; });
      var meses = {};
      nuevos.forEach(function (x) { if (x.mes < mesActual) meses[x.mes] = 1; });
      var nuevasR = Object.keys(meses).filter(function (mm) { return !rend[mm]; }).map(function (mm) {
        return { id: uid(), ministerioId: m.id, mes: mm, estado: 'aprobada', comentarioLider: '', fechaEnvio: now, comentarioTesorero: 'Historial importado desde planilla', fechaRevision: now, revisadoPor: user.id };
      });
      if (nuevasR.length) insertMany('Rendiciones', nuevasR);
      if (p.itemMensual !== undefined || p.presupuestoMensual !== undefined) {
        var patch = {};
        if (Number(p.itemMensual) > 0) patch.itemMensual = Math.round(Number(p.itemMensual));
        if (Number(p.presupuestoMensual) > 0) patch.presupuestoMensual = Math.round(Number(p.presupuestoMensual));
        if (Object.keys(patch).length) update('Ministerios', m.id, patch);
      }
      return { importados: nuevos.length, omitidos: omitidos, transferencias: nuevasT.length, rendiciones: nuevasR.length, saldosReemplazados: saldosReemplazados };
    }

    // ---------------- Miembros (solo tesorero) ----------------
    function normalNombre(t) {
      return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
    }
    function datosMiembro(p) {
      var nombre = String(p.nombre || '').replace(/\s+/g, ' ').trim();
      if (!nombre) throw TesoError('Escribe el nombre del miembro');
      if (nombre.length > 80) throw TesoError('El nombre es demasiado largo');
      // trasladado = se fue a otra iglesia; fallecido: dejan de contar desde su fecha (fechaBaja)
      var estado = ['inactivo', 'trasladado', 'fallecido'].indexOf(p.estado) >= 0 ? p.estado : 'activo';
      var nomFecha = estado === 'trasladado' ? 'traslado' : estado === 'fallecido' ? 'fallecimiento' : 'baja';
      var fn = String(p.fechaNacimiento || '').trim();
      if (fn && (!isDate(fn) || fn > env.today() || fn < '1900-01-01')) throw TesoError('Fecha de nacimiento inválida');
      var email = String(p.email || '').trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw TesoError('El correo no parece válido');
      // Fecha de baja: desde cuándo dejó de asistir (solo para inactivos)
      var baja = estado !== 'activo' ? String(p.fechaBaja || '').trim() : '';
      if (baja && (!isDate(baja) || baja > env.today() || baja < '1900-01-01')) throw TesoError('Fecha de ' + nomFecha + ' inválida');
      if ((estado === 'trasladado' || estado === 'fallecido') && !baja) throw TesoError('Indica la fecha de ' + nomFecha + ': sus diezmos cuentan hasta esa fecha');
      // Fecha de ingreso: desde cuándo es miembro (vacía = siempre contó). No cuenta en meses anteriores.
      var ingreso = String(p.fechaIngreso || '').trim();
      if (ingreso && (!isDate(ingreso) || ingreso > env.today() || ingreso < '1900-01-01')) throw TesoError('Fecha de ingreso inválida');
      if (ingreso && baja && baja < ingreso) throw TesoError('La fecha de ' + nomFecha + ' no puede ser anterior a la de ingreso');
      // Habilitado para diezmar desde: el análisis lo cuenta desde esa fecha (vacía = siempre)
      var habilitado = p.habilitadoDiezmo === 'no' ? 'no' : 'si';
      var habDesde = habilitado === 'si' ? String(p.habilitadoDesde || '').trim() : '';
      if (habDesde && (!isDate(habDesde) || habDesde > env.today() || habDesde < '1900-01-01')) throw TesoError('Fecha de habilitación inválida');
      return {
        fechaBaja: baja,
        trasladoA: estado === 'trasladado' ? String(p.trasladoA || '').replace(/\s+/g, ' ').trim().slice(0, 100) : '',
        fechaIngreso: ingreso,
        // Habilitado para diezmar: 'no' = estudiante o sin ingresos (no cuenta en la estadística de diezmos)
        habilitadoDiezmo: habilitado,
        habilitadoDesde: habDesde,
        nombre: nombre, estado: estado, fechaNacimiento: fn,
        celular: String(p.celular || '').trim().slice(0, 30), email: email.slice(0, 120),
        domicilio: String(p.domicilio || '').trim().slice(0, 200), notas: String(p.notas || '').trim().slice(0, 300),
        estadoCivil: estadoCivilValido(p.estadoCivil),
        rut: rutValido(p.rut),
        // activo con condición de tercera edad (no se le marcan ausencias)
        terceraEdad: estado === 'activo' && toBool(p.terceraEdad) ? 'si' : '',
        aniosInactivo: aniosValidos(p.aniosInactivo)
      };
    }
    // Años en que el miembro estuvo inactivo (p. ej. "2026"): ese año no cuenta en la constancia de diezmos.
    // Acepta "2026, 2028" o una lista; quedan ordenados y sin repetir.
    function aniosValidos(v) {
      var lista = Array.isArray(v) ? v : String(v || '').split(/[^0-9]+/);
      var tope = Number(env.today().slice(0, 4)), out = [];
      lista.forEach(function (x) {
        var y = Number(String(x).trim());
        if (!String(x).trim()) return;
        if (!(y >= 1950 && y <= tope)) throw TesoError('Año de inactividad inválido: ' + x);
        if (out.indexOf(y) < 0) out.push(y);
      });
      return out.sort().join(',');
    }
    // RUT chileno: se guarda como 12.345.678-9 y se revisa el dígito verificador
    function rutNormal(v) {
      var t = String(v || '').toUpperCase().replace(/[^0-9K]/g, '');
      if (t.length < 2) return '';
      var cuerpo = t.slice(0, -1), dv = t.slice(-1);
      if (!/^\d{6,8}$/.test(cuerpo)) return null;
      var suma = 0, mul = 2;
      for (var i = cuerpo.length - 1; i >= 0; i--) { suma += Number(cuerpo[i]) * mul; mul = mul === 7 ? 2 : mul + 1; }
      var r = 11 - (suma % 11);
      var esperado = r === 11 ? '0' : r === 10 ? 'K' : String(r);
      if (dv !== esperado) return null;
      return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + '-' + dv;
    }
    function rutValido(v) {
      if (!String(v || '').trim()) return '';
      var r = rutNormal(v);
      if (!r) throw TesoError('El RUT ' + String(v).trim() + ' no es válido (revisa el dígito verificador)');
      return r;
    }
    function rutRepetido(rut, id) {
      return rut ? all('Miembros').filter(function (m) { return m.rut === rut && m.id !== id; })[0] : null;
    }
    // (sin "conviviente civil": quien tiene cónyuge registrado queda casado)
    var ESTADOS_CIVILES = ['soltero', 'casado', 'separado', 'divorciado', 'viudo'];
    function estadoCivilValido(v) {
      var k = normalNombre(v).toLowerCase().replace(/\/a$|\(a\)$/, '');
      if (/^solter/.test(k)) k = 'soltero';
      if (/^casad/.test(k)) k = 'casado';
      if (/^viud/.test(k)) k = 'viudo';
      if (/^divorciad/.test(k)) k = 'divorciado';
      if (/^separad/.test(k)) k = 'separado';
      return ESTADOS_CIVILES.indexOf(k) >= 0 ? k : '';
    }
    // Une a dos miembros como matrimonio (vínculo en ambos sentidos). cid vacío = deshacer.
    // Quien tiene cónyuge registrado queda con estado civil "casado" (los dos).
    function vincularConyuge(mid, cid) {
      cid = String(cid || '');
      if (cid === mid) throw TesoError('Un miembro no puede ser su propio cónyuge');
      var yo = find('Miembros', mid);
      if (!yo) throw TesoError('Miembro no encontrado');
      if (yo.conyugeId && yo.conyugeId !== cid) {
        var antes = find('Miembros', yo.conyugeId);
        if (antes && antes.conyugeId === mid) update('Miembros', antes.id, { conyugeId: '' });
      }
      if (cid) {
        var otro = find('Miembros', cid);
        if (!otro) throw TesoError('El cónyuge elegido no está en el registro');
        if (otro.conyugeId && otro.conyugeId !== mid) {
          var exOtro = find('Miembros', otro.conyugeId);
          if (exOtro && exOtro.conyugeId === cid) update('Miembros', exOtro.id, { conyugeId: '' });
        }
        // con uno de los dos fallecido no se fuerza "casado" (el otro puede quedar viudo/a)
        var casar = yo.estado !== 'fallecido' && otro.estado !== 'fallecido';
        update('Miembros', cid, casar ? { conyugeId: mid, estadoCivil: 'casado' } : { conyugeId: mid });
        return update('Miembros', mid, casar ? { conyugeId: cid, estadoCivil: 'casado' } : { conyugeId: cid });
      }
      return update('Miembros', mid, { conyugeId: cid });
    }
    function saveMiembro(user, p) {
      var d = datosMiembro(p);
      var now = env.now();
      var r;
      if (p.id) {
        var previo = find('Miembros', p.id);
        if (!previo) throw TesoError('Miembro no encontrado');
        if (p.estadoCivil === undefined) d.estadoCivil = previo.estadoCivil || '';
        if (p.rut === undefined) d.rut = previo.rut || '';
        if (p.terceraEdad === undefined) d.terceraEdad = d.estado === 'activo' ? (previo.terceraEdad || '') : '';
        if (p.aniosInactivo === undefined) d.aniosInactivo = previo.aniosInactivo || '';
        // al pasar de "no habilitado" a habilitado, cuenta desde hoy si no se indicó otra fecha
        if (p.habilitadoDesde === undefined && d.habilitadoDiezmo === 'si') d.habilitadoDesde = previo.habilitadoDiezmo === 'no' ? env.today() : (previo.habilitadoDesde || '');
        else if (d.habilitadoDiezmo === 'si' && previo.habilitadoDiezmo === 'no' && !d.habilitadoDesde) d.habilitadoDesde = env.today();
        var otroRut = rutRepetido(d.rut, p.id);
        if (otroRut) throw TesoError('Ese RUT ya está registrado para ' + otroRut.nombre);
        r = update('Miembros', p.id, Object.assign(d, { actualizadoEn: now }));
      } else {
        var otroRutN = rutRepetido(d.rut, '');
        if (otroRutN) throw TesoError('Ese RUT ya está registrado para ' + otroRutN.nombre);
        r = insert('Miembros', Object.assign(d, { id: uid(), creadoEn: now, actualizadoEn: now, conyugeId: '' }));
      }
      if (p.conyugeId !== undefined) r = vincularConyuge(r.id, p.conyugeId);
      // matrimonio que diezma por separado: siguen como cónyuges, pero sus diezmos van cada uno por su lado
      // (se guarda en los dos para que la ficha de cualquiera diga lo mismo)
      if (p.diezmoSeparado !== undefined) {
        var sep = toBool(p.diezmoSeparado) || p.diezmoSeparado === 'si' ? 'si' : '';
        if (!r.conyugeId) sep = '';
        if (String(r.diezmoSeparado || '') !== sep) r = update('Miembros', r.id, { diezmoSeparado: sep });
        var cyS = r.conyugeId && find('Miembros', r.conyugeId);
        if (cyS && cyS.conyugeId === r.id && String(cyS.diezmoSeparado || '') !== sep) update('Miembros', cyS.id, { diezmoSeparado: sep });
      }
      // al registrar un fallecimiento, su cónyuge (si estaba casado) queda viudo/a
      var conyugeViudo = '';
      if (r.estado === 'fallecido' && (!p.id || previo.estado !== 'fallecido') && r.conyugeId) {
        var cv = find('Miembros', r.conyugeId);
        if (cv && cv.conyugeId === r.id && cv.estado !== 'fallecido' && (cv.estadoCivil === 'casado' || !cv.estadoCivil)) { update('Miembros', cv.id, { estadoCivil: 'viudo', actualizadoEn: now }); conyugeViudo = cv.nombre; }
      }
      // al trasladarse deja de aparecer en los discipulados y en los listados de ministerios (queda inactivo ahí)
      var salirDeGrupos = function (mid) {
        all('PersonasHogar').forEach(function (x) { if (x.miembroId === mid && toBool(x.activo)) update('PersonasHogar', x.id, { activo: false, actualizadoEn: now }); });
        all('Integrantes').forEach(function (i) { if (i.miembroId === mid && toBool(i.activo)) update('Integrantes', i.id, { activo: false, actualizadoEn: now }); });
      };
      if ((r.estado === 'trasladado' || r.estado === 'fallecido') && (!p.id || previo.estado !== r.estado)) salirDeGrupos(r.id);
      // el cónyuge también se traslada (misma fecha e iglesia), si así se indicó
      var conyugeTrasladado = '';
      if (r.estado === 'trasladado' && toBool(p.trasladarConyuge) && r.conyugeId) {
        var c = find('Miembros', r.conyugeId);
        if (c && c.estado === 'activo') {
          if (c.fechaIngreso && c.fechaIngreso > r.fechaBaja) throw TesoError('La fecha del traslado es anterior a la fecha en que ' + c.nombre + ' se hizo miembro');
          update('Miembros', c.id, { estado: 'trasladado', fechaBaja: r.fechaBaja, trasladoA: r.trasladoA, actualizadoEn: now });
          salirDeGrupos(c.id);
          conyugeTrasladado = c.nombre;
        }
      }
      var enl = enlazarIntegrantes(user, r, p.integranteId, !p.id);
      if (enl.completar) r = update('Miembros', r.id, enl.completar);
      return Object.assign({}, r, { enlazados: enl.nombres, conyugeTrasladado: conyugeTrasladado, conyugeViudo: conyugeViudo });
    }
    // Al registrar a alguien como miembro, queda enlazado solo a su ficha en los listados de los
    // ministerios (p. ej. Jóvenes): el elegido en el formulario, o el que tenga exactamente su mismo
    // nombre (solo si es el único con ese nombre en ese ministerio). Los datos que falten en la ficha
    // de Miembros se completan con los del listado.
    function enlazarIntegrantes(user, mb, integranteId, esNuevo) {
      var integ = all('Integrantes');
      var ya = {};
      integ.forEach(function (i) { if (i.miembroId === mb.id) ya[i.ministerioId] = true; });
      var elegidos = [];
      integranteId = esAdmin(user) ? String(integranteId || '') : '';
      if (integranteId) {
        var it = find('Integrantes', integranteId);
        if (!it) throw TesoError('Esa persona ya no está en el listado del ministerio');
        if (it.miembroId && it.miembroId !== mb.id && find('Miembros', it.miembroId)) throw TesoError(it.nombre + ' ya está enlazado a otra ficha de Miembros');
        if (it.miembroId !== mb.id) {
          if (ya[it.ministerioId]) throw TesoError(mb.nombre + ' ya está enlazado en ese listado');
          elegidos.push(it);
        }
      } else if (esNuevo) {
        var clave = normalNombre(mb.nombre);
        var porMin = {};
        integ.forEach(function (i) {
          if (normalNombre(i.nombre) !== clave) return;
          if (i.miembroId && find('Miembros', i.miembroId)) return;
          (porMin[i.ministerioId] = porMin[i.ministerioId] || []).push(i);
        });
        Object.keys(porMin).forEach(function (mid) { if (porMin[mid].length === 1 && !ya[mid]) elegidos.push(porMin[mid][0]); });
      }
      var completar = {};
      elegidos.forEach(function (i) {
        update('Integrantes', i.id, { miembroId: mb.id, actualizadoEn: env.now() });
        ['celular', 'email', 'fechaNacimiento'].forEach(function (k) { if (!mb[k] && !completar[k] && i[k]) completar[k] = i[k]; });
      });
      if (Object.keys(completar).length) completar.actualizadoEn = env.now();
      return { nombres: elegidos.map(function (i) { return i.nombre; }), completar: Object.keys(completar).length ? completar : null };
    }
    // Unir dos fichas de la misma persona (p. ej. "Amir" y "Amirahmad"): queda la ficha p.id, se completan sus
    // datos vacíos con los de la otra y todo lo de la otra (diezmos, asistencia, discipulados, listados) pasa a ella.
    function unirMiembros(user, p) {
      var queda = find('Miembros', p.id), sale = find('Miembros', p.otroId);
      if (!queda || !sale) throw TesoError('Miembro no encontrado');
      if (queda.id === sale.id) throw TesoError('Elige a otra persona');
      var now = env.now();
      var patch = { actualizadoEn: now };
      var nombre = String(p.nombre || '').replace(/\s+/g, ' ').trim();
      if (nombre && nombre !== queda.nombre) {
        if (nombre !== sale.nombre) throw TesoError('Elige uno de los dos nombres');
        patch.nombre = nombre;
      }
      ['fechaNacimiento', 'celular', 'email', 'domicilio', 'estadoCivil', 'rut'].forEach(function (k) { if (!queda[k] && sale[k]) patch[k] = sale[k]; });
      if (queda.estado === 'trasladado' && !queda.trasladoA && sale.trasladoA) patch.trasladoA = sale.trasladoA;
      if (sale.notas && normalNombre(queda.notas).indexOf(normalNombre(sale.notas)) < 0) patch.notas = ((queda.notas ? queda.notas + ' · ' : '') + sale.notas).slice(0, 300);
      // miembro desde: la fecha más antigua (vacía = siempre fue miembro)
      if (!queda.fechaIngreso || !sale.fechaIngreso) patch.fechaIngreso = '';
      else if (sale.fechaIngreso < queda.fechaIngreso) patch.fechaIngreso = sale.fechaIngreso;
      // si una de las dos fichas está activa, queda activa
      if (queda.estado !== 'activo' && sale.estado === 'activo') { patch.estado = 'activo'; patch.fechaBaja = ''; patch.trasladoA = ''; }
      if (queda.habilitadoDiezmo === 'no' && sale.habilitadoDiezmo !== 'no') patch.habilitadoDiezmo = 'si';
      if (!queda.terceraEdad && sale.terceraEdad === 'si' && (patch.estado || queda.estado) === 'activo') patch.terceraEdad = 'si';
      // inactivo un año solo si ambas fichas lo estaban (una de las dos sí participó)
      if (queda.aniosInactivo || sale.aniosInactivo) {
        var aS = String(sale.aniosInactivo || '').split(',');
        patch.aniosInactivo = String(queda.aniosInactivo || '').split(',').filter(function (y) { return y && aS.indexOf(y) >= 0; }).join(',');
      }
      // ofrenda pro templo: el compromiso y los aportes de la ficha que sale pasan a la que queda
      ['CompromisosTemplo', 'AportesTemplo'].forEach(function (t) {
        all(t).forEach(function (x) {
          var cambio = {};
          if (x.miembroId === sale.id) cambio.miembroId = queda.id;
          if (x.conyugeId === sale.id) cambio.conyugeId = queda.id;
          if (!cambio.miembroId && !cambio.conyugeId) return;
          var mId = cambio.miembroId || x.miembroId, cId = cambio.conyugeId !== undefined ? cambio.conyugeId : x.conyugeId;
          if (cId === mId) cambio.conyugeId = '';
          cambio.actualizadoEn = now;
          update(t, x.id, cambio);
        });
      });
      // Las dos fichas estaban en la misma actividad: queda una inscripción y la otra le deja sus invitados y cargas.
      // Si la que queda ya pagó (o está a cargo de otro), no se le suma nada: esas personas pagan su propia cuota
      var fundir = function (fuera, queda1, nombreF) {
        var recibe = !queda1.movId && !queda1.cargoDe;
        all('Inscripciones').forEach(function (h) { if (h.cargoDe === fuera.id && h.id !== queda1.id) update('Inscripciones', h.id, { cargoDe: recibe ? queda1.id : '', actualizadoEn: now }); });
        if (queda1.cargoDe === fuera.id) update('Inscripciones', queda1.id, { cargoDe: '', actualizadoEn: now });
        var ad = Number(fuera.cargasAdultos) || 0, ni = Number(fuera.cargasNinos) || 0;
        if (recibe && (ad || ni)) {
          // es la misma persona anotada dos veces: se conserva la cantidad mayor, no la suma
          update('Inscripciones', queda1.id, { cargasAdultos: Math.max(ad, Number(queda1.cargasAdultos) || 0), cargasNinos: Math.max(ni, Number(queda1.cargasNinos) || 0), actualizadoEn: now });
        } else if (ad > (Number(queda1.cargasAdultos) || 0) || ni > (Number(queda1.cargasNinos) || 0)) {
          return update('Inscripciones', fuera.id, { miembroId: '', nombre: ('Cargas de ' + nombreF).slice(0, 80), cargoDe: '', nino: ad ? '' : 'si', cargasAdultos: ad ? ad - 1 : 0, cargasNinos: ad ? ni : ni - 1, actualizadoEn: now });
        }
        remove('Inscripciones', fuera.id);
      };
      all('Inscripciones').forEach(function (x) {
        if (x.miembroId !== sale.id) return;
        var dup = all('Inscripciones').filter(function (y) { return y.actividadId === x.actividadId && y.miembroId === queda.id; })[0];
        if (!dup) update('Inscripciones', x.id, { miembroId: queda.id, actualizadoEn: now });
        else if (!x.movId) fundir(x, dup, queda.nombre);
        else if (!dup.movId) { fundir(dup, x, queda.nombre); update('Inscripciones', x.id, { miembroId: queda.id, actualizadoEn: now }); }
        else update('Inscripciones', x.id, { miembroId: queda.id, actualizadoEn: now });
      });
      // cónyuge
      if (!queda.conyugeId && sale.conyugeId && sale.conyugeId !== queda.id) patch.conyugeId = sale.conyugeId;
      all('Miembros').forEach(function (m) { if (m.conyugeId === sale.id && m.id !== queda.id) { var conQ = patch.conyugeId === m.id || !queda.conyugeId; update('Miembros', m.id, conQ ? { conyugeId: queda.id, estadoCivil: 'casado' } : { conyugeId: '' }); } });
      if (patch.conyugeId === undefined && queda.conyugeId === sale.id) patch.conyugeId = '';
      if (patch.conyugeId || (patch.conyugeId === undefined && queda.conyugeId)) patch.estadoCivil = 'casado';
      // diezmos
      var diezmos = 0;
      all('Diezmos').forEach(function (d) {
        var cambio = {};
        if (d.miembroId === sale.id) cambio.miembroId = queda.id;
        if (d.conyugeId === sale.id) cambio.conyugeId = queda.id;
        if (!Object.keys(cambio).length) return;
        var mid = cambio.miembroId || d.miembroId;
        if ((cambio.conyugeId || d.conyugeId) === mid) cambio.conyugeId = '';
        update('Diezmos', d.id, cambio); diezmos++;
      });
      // asistencia de cultos
      var reemplazarIds = function (lista, de, a) {
        var ids = String(lista || '').split(',').filter(Boolean), out = [];
        ids.forEach(function (id) { id = id === de ? a : id; if (out.indexOf(id) < 0) out.push(id); });
        return out.join(',');
      };
      all('Asistencias').forEach(function (s) {
        if (String(s.presentes || '').split(',').indexOf('m:' + sale.id) >= 0) update('Asistencias', s.id, { presentes: reemplazarIds(s.presentes, 'm:' + sale.id, 'm:' + queda.id) });
      });
      // discipulados: si ambas estaban en el mismo grupo, se juntan sus asistencias en una sola fila
      all('PersonasHogar').forEach(function (x) {
        if (x.miembroId !== sale.id) return;
        var ya = all('PersonasHogar').filter(function (y) { return y.grupoId === x.grupoId && y.miembroId === queda.id; })[0];
        if (!ya) { update('PersonasHogar', x.id, { miembroId: queda.id, actualizadoEn: now }); return; }
        all('AsistenciasHogar').forEach(function (s) {
          if (s.grupoId === x.grupoId && String(s.presentes || '').split(',').indexOf(x.id) >= 0) update('AsistenciasHogar', s.id, { presentes: reemplazarIds(s.presentes, x.id, ya.id) });
        });
        if (toBool(x.activo) && !toBool(ya.activo)) update('PersonasHogar', ya.id, { activo: true });
        remove('PersonasHogar', x.id);
      });
      all('GruposHogar').forEach(function (g) {
        var ids = String(g.lideres || '').split(',');
        if (ids.indexOf(sale.id) >= 0) update('GruposHogar', g.id, { lideres: reemplazarIds(g.lideres, sale.id, queda.id) });
      });
      // listados de ministerios
      all('Integrantes').forEach(function (i) {
        var yaEnLista = function () { return all('Integrantes').some(function (j) { return j.id !== i.id && j.ministerioId === i.ministerioId && (j.miembroId === queda.id || j.miembroId2 === queda.id); }); };
        if (i.miembroId2 === sale.id) {
          // si quien queda ya está en ese listado (o es el mismo titular), aquí queda solo el nombre escrito
          update('Integrantes', i.id, i.miembroId === queda.id || yaEnLista() ? { miembroId2: '', nombre2: i.miembroId === queda.id ? '' : sale.nombre, actualizadoEn: now } : { miembroId2: queda.id, actualizadoEn: now });
        }
        if (i.miembroId !== sale.id) return;
        var ya = yaEnLista();
        update('Integrantes', i.id, ya ? { miembroId: '', nombre: sale.nombre, actualizadoEn: now } : { miembroId: queda.id, actualizadoEn: now });
      });
      remove('Miembros', sale.id);
      var r = update('Miembros', queda.id, patch);
      return { miembro: r, diezmos: diezmos };
    }
    function deleteMiembro(user, p) {
      var mb = find('Miembros', p.id);
      if (!mb) throw TesoError('Miembro no encontrado');
      if (all('Diezmos').some(function (x) { return x.miembroId === mb.id || x.conyugeId === mb.id; })) {
        throw TesoError(esAdmin(user) ? 'Este miembro tiene diezmos registrados. Márcalo como inactivo en vez de eliminarlo.' : 'Este miembro no se puede eliminar. Márcalo como inactivo.');
      }
      var enTemplo = function (x) { return x.miembroId === mb.id || x.conyugeId === mb.id; };
      if (all('CompromisosTemplo').some(enTemplo) || all('AportesTemplo').some(enTemplo)) {
        throw TesoError(esAdmin(user) ? 'Este miembro tiene un compromiso con la ofrenda pro templo. Márcalo como inactivo en vez de eliminarlo (o elimina primero su compromiso en Pro templo).' : 'Este miembro no se puede eliminar. Márcalo como inactivo.');
      }
      // Asistencia de cultos: si está en el listado de un ministerio, sus asistencias vuelven a ese integrante;
      // si no, no se elimina (se perdería su historial)
      var conCultos = asistenciasCon('m:' + mb.id);
      var integEnl = all('Integrantes').filter(function (i) { return i.miembroId === mb.id; })[0];
      if (conCultos.length && !integEnl) throw TesoError('Tiene asistencias registradas: márcalo como inactivo en vez de eliminarlo.');
      var insMb = all('Inscripciones').filter(function (x) { return x.miembroId === mb.id; });
      if (insMb.some(function (x) { return x.movId; })) throw TesoError('Tiene cuotas pagadas en actividades de la tesorería: márcalo como inactivo en vez de eliminarlo.');
      // sus invitados quedan inscritos y pagan su propia cuota
      insMb.forEach(function (x) {
        all('Inscripciones').forEach(function (h) { if (h.cargoDe === x.id) update('Inscripciones', h.id, { cargoDe: '', actualizadoEn: env.now() }); });
        remove('Inscripciones', x.id);
      });
      if (mb.conyugeId) { var c = find('Miembros', mb.conyugeId); if (c && c.conyugeId === mb.id) update('Miembros', c.id, { conyugeId: '' }); }
      if (conCultos.length) reemplazarPresente(conCultos, 'm:' + mb.id, 'i:' + integEnl.id);
      // Los integrantes de ministerios enlazados a esta ficha quedan como no miembros con sus datos
      all('Integrantes').forEach(function (i) {
        if (i.miembroId2 === mb.id) update('Integrantes', i.id, { miembroId2: '', nombre2: mb.nombre, actualizadoEn: env.now() });
        if (i.miembroId === mb.id) update('Integrantes', i.id, { miembroId: '', nombre: mb.nombre, celular: mb.celular || i.celular, email: mb.email || i.email, fechaNacimiento: mb.fechaNacimiento || i.fechaNacimiento, actualizadoEn: env.now() });
      });
      all('PersonasHogar').forEach(function (x) {
        if (x.miembroId === mb.id) update('PersonasHogar', x.id, { miembroId: '', nombre: mb.nombre, celular: x.celular || mb.celular || '', actualizadoEn: env.now() });
      });
      remove('Miembros', mb.id);
      return { id: mb.id };
    }
    function importarMiembros(user, p) {
      var items = p.items || [];
      if (!items.length) throw TesoError('No hay miembros para importar');
      if (items.length > 2000) throw TesoError('Demasiadas filas');
      var existentes = {};
      all('Miembros').forEach(function (m) { existentes[normalNombre(m.nombre)] = 1; });
      var now = env.now(), nuevos = [], omitidos = 0;
      items.forEach(function (it, i) {
        var d;
        try { d = datosMiembro(it); } catch (e) { throw TesoError('Fila ' + (i + 1) + ': ' + e.message); }
        var k = normalNombre(d.nombre);
        if (existentes[k] && !it.permitirRepetido) { omitidos++; return; }
        existentes[k] = 1;
        nuevos.push(Object.assign(d, { id: uid(), creadoEn: now, actualizadoEn: now }));
      });
      if (nuevos.length) insertMany('Miembros', nuevos);
      return { importados: nuevos.length, omitidos: omitidos };
    }

    // Completar fichas desde un listado: a los que ya existen solo se les llenan los datos vacíos
    // (opcionalmente se pone el nombre completo y se marcan activos); los demás se agregan como activos.
    function completarMiembros(user, p) {
      var items = p.items || [];
      if (!items.length) throw TesoError('No hay miembros para cargar');
      if (items.length > 2000) throw TesoError('Demasiadas filas');
      // Todo o nada: primero se validan todas las filas y se arman los cambios; recién al final se guardan
      var now = env.now(), completados = 0, sinCambios = 0, nuevos = [], usados = {}, cambios = [], rutOmitidos = [], rutsLote = {};
      var rutLibre = function (rut, id, nombre) {
        if (!rut) return false;
        if (rutRepetido(rut, id) || (rutsLote[rut] && rutsLote[rut] !== id)) { rutOmitidos.push(nombre + ' (' + rut + ')'); return false; }
        rutsLote[rut] = id; return true;
      };
      var existentes = {};
      all('Miembros').forEach(function (m) { existentes[normalNombre(m.nombre)] = m.id; });
      items.forEach(function (it, i) {
        var d;
        // inactivo = figura como "miembro inactivo" en el histórico: queda inscrito, pero inactivo
        try { d = datosMiembro(Object.assign({}, it, { estado: it.inactivo ? 'inactivo' : 'activo', fechaBaja: '' })); } catch (e) { throw TesoError('Fila ' + (i + 1) + ' (' + (it.nombre || '') + '): ' + e.message); }
        if (it.id) {
          var m = find('Miembros', it.id);
          if (!m) throw TesoError('Fila ' + (i + 1) + ': ' + d.nombre + ' ya no está en el registro');
          if (usados[m.id]) throw TesoError(m.nombre + ' quedó elegido para dos personas del listado');
          usados[m.id] = true;
          var patch = {};
          ['fechaNacimiento', 'estadoCivil', 'domicilio', 'fechaIngreso', 'celular', 'email'].forEach(function (k) { if (d[k] && !m[k]) patch[k] = d[k]; });
          if (d.rut && !m.rut && rutLibre(d.rut, m.id, d.nombre)) patch.rut = d.rut;
          if (d.notas && normalNombre(m.notas).indexOf(normalNombre(d.notas)) < 0) patch.notas = (m.notas ? m.notas + ' · ' : '') + d.notas;
          if (patch.fechaIngreso && m.fechaBaja && m.fechaBaja < patch.fechaIngreso) delete patch.fechaIngreso;
          if (it.renombrar && d.nombre !== m.nombre) {
            var otro = existentes[normalNombre(d.nombre)];
            if (!otro || otro === m.id) patch.nombre = d.nombre;
          }
          // solo un miembro activo pasa a inactivo (un trasladado conserva su estado y su iglesia de destino)
          if (it.inactivo) { if (m.estado === 'activo') patch.estado = 'inactivo'; }
          else if (it.activar && m.estado === 'inactivo') { patch.estado = 'activo'; patch.fechaBaja = ''; }
          if (!Object.keys(patch).length) { sinCambios++; return; }
          if (patch.notas) patch.notas = patch.notas.slice(0, 300);
          patch.actualizadoEn = now;
          cambios.push({ id: m.id, patch: patch });
          if (patch.nombre) { delete existentes[normalNombre(m.nombre)]; existentes[normalNombre(patch.nombre)] = m.id; }
          completados++;
        } else {
          var k = normalNombre(d.nombre);
          if (existentes[k]) throw TesoError(d.nombre + ' ya está en el registro: elígelo en vez de agregarlo como nuevo');
          var id = uid();
          if (d.rut && !rutLibre(d.rut, id, d.nombre)) d.rut = '';
          existentes[k] = id;
          nuevos.push(Object.assign(d, { id: id, conyugeId: '', creadoEn: now, actualizadoEn: now }));
        }
      });
      cambios.forEach(function (c) { update('Miembros', c.id, c.patch); });
      if (nuevos.length) insertMany('Miembros', nuevos);
      return { completados: completados, agregados: nuevos.length, sinCambios: sinCambios, rutOmitidos: rutOmitidos };
    }

    // ---------------- Diezmos por hermano (solo tesorero) ----------------
    // Registro de control: no mueve la caja (los diezmos ya entran a la tesorería
    // general al registrar el culto). La página compara ambos totales por mes.
    function datosDiezmo(p) {
      var mb = find('Miembros', p.miembroId);
      if (!mb) throw TesoError('Miembro no encontrado');
      if (!isDate(p.fecha)) throw TesoError('Fecha inválida');
      if (p.fecha > env.today()) throw TesoError('La fecha no puede ser futura');
      if (p.fecha < '2000-01-01') throw TesoError('Fecha inválida');
      var monto = Math.round(Number(p.monto));
      if (!(monto > 0)) throw TesoError('El monto debe ser mayor a 0');
      if (monto > MAX_MONTO) throw TesoError('El monto es demasiado grande');
      var conyugeId = String(p.conyugeId || '');
      if (conyugeId) {
        if (conyugeId === mb.id) throw TesoError('El cónyuge no puede ser el mismo hermano');
        if (!find('Miembros', conyugeId)) throw TesoError('El cónyuge no está en el registro de miembros');
      }
      // mes al que corresponde el diezmo (p. ej. se da el 11 de septiembre por julio); por defecto, el mes de la fecha
      var mes = String(p.mes || '').trim() || p.fecha.slice(0, 7);
      if (!isMonth(mes) || mes < '2000-01' || mes > sumarMeses(env.today().slice(0, 7), 12)) throw TesoError('Mes al que corresponde inválido');
      // especial: ingreso extraordinario (herencia, bono…), aparte del diezmo regular de cada mes
      return { miembroId: mb.id, conyugeId: conyugeId, fecha: p.fecha, mes: mes, monto: monto, medio: String(p.medio || '').trim().slice(0, 30), notas: String(p.notas || '').trim().slice(0, 200), especial: toBool(p.especial) || p.especial === 'si' ? 'si' : '' };
    }
    function sumarMeses(m, n) {
      var y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + n;
      y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12;
      return y + '-' + ('0' + (mo + 1)).slice(-2);
    }
    // Un diezmo de varios meses se reparte en partes iguales (el resto, en el primero)
    function repartirMeses(monto, n) {
      var base = Math.floor(monto / n), resto = monto - base * n;
      var out = [];
      for (var i = 0; i < n; i++) out.push(base + (i === 0 ? resto : 0));
      return out;
    }
    // Ingreso en la tesorería general vinculado a un diezmo: entra a la caja en la fecha en que se dio
    function catDiezmo(d) { return d.especial === 'si' ? 'Diezmos especiales' : 'Diezmos'; }
    function descDiezmo(d) { return (d.especial === 'si' ? 'Diezmo especial' : 'Diezmo') + (d.medio ? ' · ' + d.medio.toLowerCase() : ''); }
    function ingresoDeDiezmo(user, d, diezmoId) {
      var now = env.now();
      return insert('MovimientosGenerales', {
        id: uid(), fecha: d.fecha, mes: d.fecha.slice(0, 7), tipo: 'ingreso', categoria: catDiezmo(d), grupo: grupoDe('ingreso', catDiezmo(d)),
        descripcion: descDiezmo(d), monto: d.monto, medio: d.medio, archivoId: '', ministerioId: '',
        origen: 'diezmo', refId: diezmoId, creadoPor: user.id, creadoEn: now, actualizadoEn: now
      });
    }
    function movDeDiezmo(x) {
      var g = x.movGeneralId ? find('MovimientosGenerales', x.movGeneralId) : null;
      return g && g.origen === 'diezmo' ? g : null; // solo los creados 1:1 (no el total de un culto)
    }
    function saveDiezmo(user, p) {
      var d = datosDiezmo(p);
      var now = env.now();
      // comprobante (foto o PDF de la transferencia), opcional
      var archivoNuevo = guardarArchivo(p.archivo, ['Comprobantes diezmos', d.mes]);
      if (p.id) {
        var actual = find('Diezmos', p.id);
        if (!actual) throw TesoError('Registro no encontrado');
        if (p.especial === undefined) d.especial = actual.especial || '';
        // Diezmo que es parte de un culto: queda en la fecha del culto y lo identificado no puede superar su total
        var culto = actual.movGeneralId ? find('MovimientosGenerales', actual.movGeneralId) : null;
        if (culto && culto.origen !== 'diezmo') {
          if (d.fecha !== culto.fecha) throw TesoError('Este diezmo es parte del culto del ' + culto.fecha.split('-').reverse().join('-') + ': su fecha no se puede cambiar.');
          var otros = all('Diezmos').reduce(function (a, x) { return a + (x.movGeneralId === culto.id && x.id !== actual.id ? (Number(x.monto) || 0) : 0); }, 0);
          if (otros + d.monto > culto.monto) throw TesoError('Lo identificado por hermano superaría el total del culto (' + pesos(culto.monto) + '). Corrige primero el ingreso del culto en Tesorería.');
        }
        if (archivoNuevo) { borrarArchivo(actual.archivoId); d.archivoId = archivoNuevo; }
        else if (p.quitarArchivo) { borrarArchivo(actual.archivoId); d.archivoId = ''; }
        var g = movDeDiezmo(actual);
        // un diezmo que es parte del total de un culto no puede ser especial (el culto es diezmo regular)
        if (culto && culto.origen !== 'diezmo' && d.especial === 'si') throw TesoError('Este diezmo es parte del total de un culto: no se puede marcar como especial.');
        if (g) update('MovimientosGenerales', g.id, { fecha: d.fecha, mes: d.fecha.slice(0, 7), monto: d.monto, medio: d.medio, categoria: catDiezmo(d), grupo: grupoDe('ingreso', catDiezmo(d)), descripcion: descDiezmo(d), actualizadoEn: now });
        return update('Diezmos', p.id, Object.assign(d, { actualizadoEn: now }));
      }
      // diezmo de varios meses: un registro por mes, con el monto repartido en partes iguales.
      // Los meses pueden venir elegidos uno a uno (mesesLista, p. ej. septiembre y noviembre) o como cantidad
      // de meses seguidos desde "mes" (meses)
      var lista;
      if (Array.isArray(p.mesesLista) && p.mesesLista.length) {
        lista = [];
        p.mesesLista.forEach(function (m) {
          m = String(m || '').trim();
          if (!isMonth(m) || m < '2000-01' || m > sumarMeses(env.today().slice(0, 7), 12)) throw TesoError('Mes del diezmo inválido: ' + m);
          if (lista.indexOf(m) < 0) lista.push(m);
        });
        if (lista.length > 12) throw TesoError('Elige como máximo 12 meses');
        lista.sort();
        d.mes = lista[0];
      } else {
        var cant = Math.max(1, Math.min(12, Math.round(Number(p.meses) || 1)));
        lista = [];
        for (var k = 0; k < cant; k++) lista.push(sumarMeses(d.mes, k));
      }
      var n = lista.length;
      if (n > 1 && d.especial === 'si') throw TesoError('Un diezmo especial es un ingreso de una sola vez: no se reparte en varios meses.');
      if (n > 1) {
        if (d.monto < n) throw TesoError('El monto es muy bajo para repartirlo en ' + n + ' meses');
        var partes = repartirMeses(d.monto, n);
        var ultimoMes = lista[n - 1];
        if (ultimoMes > sumarMeses(env.today().slice(0, 7), 12)) throw TesoError('Los meses del diezmo no pueden ir más allá de un año desde hoy');
        var seguidos = lista.every(function (m, i) { return i === 0 || m === sumarMeses(lista[i - 1], 1); });
        var nota = 'Diezmo de ' + n + ' meses (' + (seguidos ? labelMes(d.mes) + ' a ' + labelMes(ultimoMes) : lista.map(labelMes).join(', ')) + ')';
        var creados = partes.map(function (monto, i) {
          var x = Object.assign({}, d, { mes: lista[i], monto: monto, notas: (d.notas ? d.notas + ' · ' : '') + nota, id: uid(), creadoPor: user.id, creadoEn: now, actualizadoEn: now, archivoId: i === 0 ? archivoNuevo : '' });
          x.movGeneralId = p.sumarACaja ? ingresoDeDiezmo(user, x, x.id).id : '';
          return insert('Diezmos', x);
        });
        return Object.assign({}, creados[0], { creados: creados.length });
      }
      var id = uid();
      var movId = p.sumarACaja ? ingresoDeDiezmo(user, d, id).id : '';
      return insert('Diezmos', Object.assign(d, { id: id, creadoPor: user.id, creadoEn: now, actualizadoEn: now, movGeneralId: movId, archivoId: archivoNuevo }));
    }
    function saveDiezmosLote(user, p) {
      var items = (p.items || []).filter(function (it) { return Number(it.monto) > 0; });
      if (!items.length) throw TesoError('Ingresa al menos un monto');
      var now = env.now();
      var filas = items.map(function (it, i) {
        try {
          return Object.assign(datosDiezmo({ miembroId: it.miembroId, conyugeId: it.conyugeId, fecha: p.fecha, mes: it.mes || p.mes, monto: it.monto, medio: p.medio, notas: it.notas, especial: it.especial }), { id: uid(), creadoPor: user.id, creadoEn: now, actualizadoEn: now, movGeneralId: '' });
        } catch (e) { throw TesoError('Fila ' + (i + 1) + ': ' + e.message); }
      });
      if (p.sumarACaja) {
        var movs = filas.map(function (f) {
          var g = { id: uid(), fecha: f.fecha, mes: f.fecha.slice(0, 7), tipo: 'ingreso', categoria: catDiezmo(f), grupo: grupoDe('ingreso', catDiezmo(f)), descripcion: descDiezmo(f), monto: f.monto, medio: f.medio, archivoId: '', ministerioId: '', origen: 'diezmo', refId: f.id, creadoPor: user.id, creadoEn: now, actualizadoEn: now };
          f.movGeneralId = g.id;
          return g;
        });
        insertMany('MovimientosGenerales', movs);
      }
      insertMany('Diezmos', filas);
      return { creados: filas.length, enCaja: !!p.sumarACaja };
    }
    // Historial (p. ej. el cuaderno de la tesorera anterior). No suma a la caja:
    // esos meses ya están en la tesorería general. No duplica por refId.
    function importarDiezmos(user, p) {
      var items = p.items || [];
      if (!items.length) throw TesoError('No hay diezmos para importar');
      if (items.length > 3000) throw TesoError('Demasiadas filas');
      var existentes = {};
      all('Diezmos').forEach(function (x) { if (x.refId) existentes[x.refId] = 1; });
      var now = env.now(), nuevos = [], omitidos = 0;
      items.forEach(function (it, i) {
        var ref = String(it.refId || '');
        if (!ref) throw TesoError('Fila ' + (i + 1) + ': falta el identificador de origen');
        if (existentes[ref]) { omitidos++; return; }
        var d;
        try { d = datosDiezmo(it); } catch (e) { throw TesoError('Fila ' + (i + 1) + ': ' + e.message); }
        existentes[ref] = 1;
        nuevos.push(Object.assign(d, { id: uid(), creadoPor: user.id, creadoEn: now, actualizadoEn: now, movGeneralId: '', refId: ref }));
      });
      if (nuevos.length) insertMany('Diezmos', nuevos);
      var vinculados = 0;
      if (p.vincularMatrimonios) {
        nuevos.forEach(function (x) {
          if (!x.conyugeId) return;
          var a = find('Miembros', x.miembroId), b = find('Miembros', x.conyugeId);
          if (!a || !b) return;
          if (a.conyugeId === b.id && b.conyugeId === a.id) return;
          if (a.conyugeId || b.conyugeId) return; // ya tienen otro cónyuge: no se cambia
          vincularConyuge(a.id, b.id);
          vinculados++;
        });
      }
      return { importados: nuevos.length, omitidos: omitidos, matrimonios: vinculados };
    }
    function deleteDiezmo(user, p) {
      var x = find('Diezmos', p.id);
      if (!x) throw TesoError('Registro no encontrado');
      var g = movDeDiezmo(x);
      if (g) remove('MovimientosGenerales', g.id);
      borrarArchivo(x.archivoId);
      remove('Diezmos', String(p.id));
      return { id: p.id };
    }

    // ---------------- Ofrenda pro templo ----------------
    // Compromiso: un hermano (o matrimonio) ofrenda un monto mensual desde un mes (y hasta otro, si terminó).
    // Aporte: lo que entregó para un mes; con "Sumar a la caja" entra como ingreso "Ofrenda pro-templo" en la tesorería.
    var CAT_TEMPLO = 'Ofrenda pro-templo';
    function datosCompromiso(p) {
      // un miembro (con su ficha) o alguien que no es miembro (solo el nombre)
      var nombre = String(p.nombre || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      var mb = p.miembroId ? find('Miembros', p.miembroId) : null;
      if (p.miembroId && !mb) throw TesoError('Hermano no encontrado');
      if (!mb && !nombre) throw TesoError('Elige al hermano o escribe el nombre de quien no es miembro');
      var cy = mb && p.conyugeId ? find('Miembros', p.conyugeId) : null;
      if (p.conyugeId && !cy) throw TesoError('Cónyuge no encontrado');
      if (cy && mb && cy.id === mb.id) throw TesoError('El cónyuge debe ser otra persona');
      var monto = Math.round(Number(p.monto));
      if (!(monto > 0)) throw TesoError('Indica el monto mensual comprometido');
      if (monto > MAX_MONTO) throw TesoError('El monto es demasiado grande');
      var desde = String(p.desde || '').trim();
      if (!isMonth(desde) || desde < '2000-01') throw TesoError('Indica desde qué mes se comprometió');
      var hasta = String(p.hasta || '').trim();
      var vigente = !(p.activo === false || p.activo === '');
      // un compromiso terminado sin mes de término termina este mes
      if (!vigente && !hasta) hasta = env.today().slice(0, 7) < desde ? desde : env.today().slice(0, 7);
      if (hasta && (!isMonth(hasta) || hasta < desde)) throw TesoError('El mes de término debe ser igual o posterior al de inicio');
      return { miembroId: mb ? mb.id : '', nombre: mb ? '' : nombre, conyugeId: cy ? cy.id : '', monto: monto, desde: desde, hasta: hasta, notas: String(p.notas || '').trim().slice(0, 300), activo: vigente };
    }
    function saveCompromiso(user, p) {
      var d = datosCompromiso(p);
      var otro = d.miembroId && all('CompromisosTemplo').filter(function (c) {
        return c.id !== String(p.id || '') && toBool(c.activo) && (c.miembroId === d.miembroId || c.conyugeId === d.miembroId || (d.conyugeId && (c.miembroId === d.conyugeId || c.conyugeId === d.conyugeId)));
      })[0];
      if (otro && d.activo) throw TesoError('Ese hermano ya tiene un compromiso activo: edítalo en vez de crear otro.');
      var now = env.now();
      if (p.id) {
        if (!find('CompromisosTemplo', p.id)) throw TesoError('Compromiso no encontrado');
        // los aportes ya registrados quedan con las personas del compromiso
        all('AportesTemplo').filter(function (a) { return a.compromisoId === String(p.id); }).forEach(function (a) {
          if (a.miembroId !== d.miembroId || a.conyugeId !== d.conyugeId) update('AportesTemplo', a.id, { miembroId: d.miembroId, conyugeId: d.conyugeId, actualizadoEn: now });
        });
        return update('CompromisosTemplo', p.id, Object.assign(d, { actualizadoEn: now }));
      }
      return insert('CompromisosTemplo', Object.assign(d, { id: uid(), creadoPor: user.id, creadoEn: now, actualizadoEn: now }));
    }
    function deleteCompromiso(user, p) {
      var c = find('CompromisosTemplo', p.id);
      if (!c) throw TesoError('Compromiso no encontrado');
      if (all('AportesTemplo').some(function (a) { return a.compromisoId === c.id; })) throw TesoError('Tiene aportes registrados: en vez de eliminarlo, márcalo como terminado (así se conserva lo que entregó).');
      remove('CompromisosTemplo', c.id);
      return { id: c.id };
    }
    function descTemplo(a) {
      var cT = find('CompromisosTemplo', a.compromisoId);
      var quien = (a.miembroId ? nombreDe('Miembros', a.miembroId) : (cT && cT.nombre) || '') + (a.conyugeId ? ' y ' + nombreDe('Miembros', a.conyugeId) : '');
      return 'Compromiso pro templo · ' + quien + ' · ' + labelMes(a.mes);
    }
    function datosAporte(p, c) {
      var monto = Math.round(Number(p.monto));
      if (!(monto > 0)) throw TesoError('El monto debe ser mayor a 0');
      if (monto > MAX_MONTO) throw TesoError('El monto es demasiado grande');
      if (!isDate(p.fecha) || p.fecha > env.today() || p.fecha < '2000-01-01') throw TesoError('Fecha de entrega inválida');
      var mes = String(p.mes || p.fecha.slice(0, 7));
      if (!isMonth(mes) || mes < '2000-01' || mes > sumarMeses(env.today().slice(0, 7), 12)) throw TesoError('Mes del aporte inválido');
      return { compromisoId: c.id, miembroId: c.miembroId, conyugeId: c.conyugeId || '', mes: mes, fecha: p.fecha, monto: monto, medio: String(p.medio || '').trim().slice(0, 30), notas: String(p.notas || '').trim().slice(0, 200) };
    }
    function ingresoTemplo(user, a, aporteId) {
      var now = env.now();
      return insert('MovimientosGenerales', {
        id: uid(), fecha: a.fecha, mes: a.fecha.slice(0, 7), tipo: 'ingreso', categoria: CAT_TEMPLO, grupo: grupoDe('ingreso', CAT_TEMPLO),
        descripcion: descTemplo(a), monto: a.monto, medio: a.medio, archivoId: '', ministerioId: '',
        origen: 'protemplo', refId: aporteId, creadoPor: user.id, creadoEn: now, actualizadoEn: now
      });
    }
    function movDeAporte(a) {
      var g = a.movGeneralId ? find('MovimientosGenerales', a.movGeneralId) : null;
      return g && g.origen === 'protemplo' ? g : null;
    }
    // La ofrenda pro templo se lleva en un fondo aparte: los aportes nunca entran a la caja de la tesorería general.
    // Si un aporte antiguo tenía un ingreso en la caja, al corregirlo ese ingreso se quita.
    function guardarAporte(user, p) {
      var c = find('CompromisosTemplo', p.compromisoId);
      if (!c) throw TesoError('Compromiso no encontrado');
      var d = datosAporte(p, c);
      var now = env.now();
      if (p.id) {
        var actual = find('AportesTemplo', p.id);
        if (!actual) throw TesoError('Aporte no encontrado');
        var g = movDeAporte(actual);
        if (g) remove('MovimientosGenerales', g.id);
        return update('AportesTemplo', actual.id, Object.assign(d, { movGeneralId: '', actualizadoEn: now }));
      }
      return insert('AportesTemplo', Object.assign(d, { id: uid(), movGeneralId: '', creadoPor: user.id, creadoEn: now, actualizadoEn: now }));
    }
    // quita de la caja los ingresos que se habían creado desde Pro templo (fondo aparte)
    function quitarAportesTemploDeCaja(user) {
      var now = env.now(), n = 0, monto = 0;
      all('AportesTemplo').forEach(function (a) {
        var g = movDeAporte(a);
        if (g) { remove('MovimientosGenerales', g.id); n++; monto += g.monto; }
        if (a.movGeneralId) update('AportesTemplo', a.id, { movGeneralId: '', actualizadoEn: now });
      });
      // ingresos con origen pro templo que quedaron sin su aporte
      all('MovimientosGenerales').forEach(function (m) {
        if (m.origen === 'protemplo') { remove('MovimientosGenerales', m.id); n++; monto += m.monto; }
      });
      return { quitados: n, monto: monto };
    }
    function saveAporteTemplo(user, p) { return guardarAporte(user, p); }
    // varios a la vez (p. ej. los sobres del domingo): [{ compromisoId, mes, monto }] con una fecha, medio y "Sumar a la caja"
    function saveAportesTemploLote(user, p) {
      var items = Array.isArray(p.items) ? p.items : [];
      if (!items.length) throw TesoError('No hay aportes para registrar');
      if (items.length > 300) throw TesoError('Demasiados aportes de una vez');
      var hechos = items.filter(function (it) { return Number(it.monto) > 0; }).map(function (it) {
        return guardarAporte(user, { compromisoId: it.compromisoId, mes: it.mes || p.mes, monto: it.monto, fecha: p.fecha, medio: p.medio, notas: it.notas });
      });
      if (!hechos.length) throw TesoError('Escribe al menos un monto');
      return { creados: hechos.length };
    }
    function deleteAporteTemplo(user, p) {
      var a = find('AportesTemplo', p.id);
      if (!a) throw TesoError('Aporte no encontrado');
      var g = movDeAporte(a);
      if (g) remove('MovimientosGenerales', g.id);
      remove('AportesTemplo', a.id);
      return { id: a.id };
    }
    // datos del préstamo (monto, cuota del banco, cantidad de cuotas, primera cuota) y desde cuándo se recauda
    function saveProTemplo(user, p) {
      var n = function (v) { var x = Math.round(Number(v) || 0); if (x < 0 || x > MAX_MONTO) throw TesoError('Monto inválido'); return x; };
      var datos = { prestamo: n(p.prestamo), cuota: n(p.cuota), cuotas: Math.min(600, n(p.cuotas)), primeraCuota: isMonth(String(p.primeraCuota || '')) ? String(p.primeraCuota) : '', inicio: isMonth(String(p.inicio || '')) ? String(p.inicio) : '', nota: String(p.nota || '').trim().slice(0, 300) };
      var v = JSON.stringify(datos);
      if (find('Config', 'proTemplo')) update('Config', 'proTemplo', { valor: v }); else insert('Config', { id: 'proTemplo', valor: v });
      return datos;
    }

    // ---------------- Tipos de gasto del presupuesto: pasar los gastos registrados a las categorías nuevas ----------------
    function actualizarCategoriasGasto(user, p) {
      var cambios = [];
      all('MovimientosGenerales').forEach(function (m) {
        if (m.tipo !== 'gasto' || !CAT_ANTIGUA[m.categoria]) return;
        cambios.push({ m: m, nueva: categoriaGastoNueva(m.categoria, m.descripcion) });
      });
      var resumen = {};
      cambios.forEach(function (c) { var k = c.m.categoria + ' → ' + c.nueva; resumen[k] = (resumen[k] || 0) + 1; });
      if (!p.aplicar) return { total: cambios.length, resumen: resumen };
      var now = env.now();
      cambios.forEach(function (c) { update('MovimientosGenerales', c.m.id, { categoria: c.nueva, grupo: grupoDe('gasto', c.nueva), actualizadoEn: now }); });
      // los que ya tenían una categoría vigente quedan con el nombre de su tipo nuevo
      var tipos = 0;
      all('MovimientosGenerales').forEach(function (m) {
        if (m.tipo !== 'gasto') return;
        var g = grupoDe('gasto', m.categoria);
        if (m.grupo !== g) { update('MovimientosGenerales', m.id, { grupo: g }); tipos++; }
      });
      return { total: cambios.length, resumen: resumen, tiposActualizados: tipos, aplicado: true };
    }

    // ---------------- Archivos (boletas) ----------------
    function getArchivo(user, p) {
      var id = String(p.id || '');
      if (!id) throw TesoError('Archivo inválido');
      var ok;
      if (esAdmin(user)) {
        // Solo archivos registrados en la app (no cualquier archivo del Drive de la cuenta que publicó el servidor)
        ok = ['MovimientosMinisterios', 'MovimientosGenerales', 'Diezmos'].some(function (t) {
          return all(t).some(function (r) { return r.archivoId === id; });
        });
      } else {
        var misMin = idsMinisterios(user);
        ok = all('MovimientosMinisterios').some(function (m) { return m.archivoId === id && misMin.indexOf(m.ministerioId) >= 0; });
      }
      if (!ok) throw TesoError('No tienes permiso para ver este archivo', 'FORBIDDEN');
      return files.get(id);
    }

    // ---------------- Administración ----------------
    function saveMinisterio(user, p) {
      var nombre = String(p.nombre || '').trim();
      if (!nombre) throw TesoError('El ministerio necesita un nombre');
      var actual = p.id ? find('Ministerios', p.id) : null;
      var monto = function (v, previo) {
        if (v === undefined || v === null || v === '') return previo || 0;
        return Math.min(MAX_MONTO, Math.max(0, Math.round(Number(v) || 0)));
      };
      var d = {
        nombre: nombre,
        color: /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : (actual ? actual.color : '#3a6ea5'),
        icono: String(p.icono || (actual ? actual.icono : '⛪')).slice(0, 4),
        itemMensual: monto(p.itemMensual, actual && actual.itemMensual),
        presupuestoMensual: monto(p.presupuestoMensual, actual && actual.presupuestoMensual),
        activo: p.activo === undefined ? (actual ? actual.activo : true) : toBool(p.activo),
        // Listado de integrantes y actividades con cuota: 'si' / 'no'
        actividades: p.actividades === undefined ? (actual ? actual.actividades : '') : (p.actividades === 'si' || p.actividades === true ? 'si' : 'no'),
        // Integrantes por matrimonio: se cuentan (listado, asistencia, actividades) como matrimonios
        porMatrimonio: p.porMatrimonio === undefined ? (actual ? actual.porMatrimonio || '' : '') : (p.porMatrimonio === 'si' || p.porMatrimonio === true ? 'si' : 'no')
      };
      if (actual && lideraMin(user, actual.id)) {
        var cambiaDinero = d.itemMensual !== (Number(actual.itemMensual) || 0) || d.presupuestoMensual !== (Number(actual.presupuestoMensual) || 0) || (p.saldoInicial !== undefined && Math.round(Number(p.saldoInicial) || 0) !== all('MovimientosMinisterios').filter(function (x) { return x.ministerioId === actual.id && x.categoria === SALDO_INICIAL; }).reduce(function (t, x) { return t + Number(x.monto); }, 0));
        if (cambiaDinero) throw TesoError('Lideras ' + actual.nombre + ': su ítem, presupuesto y saldo inicial los cambia otra persona de tesorería (otro tesorero, el pastor o el administrador).');
      }
      var dupNombre = all('Ministerios').some(function (x) { return normalNombre(x.nombre) === normalNombre(nombre) && x.id !== p.id; });
      if (dupNombre) throw TesoError('Ya existe un ministerio llamado ' + nombre);
      // el saldo inicial se valida antes de guardar nada (si falla, no queda el ministerio a medias)
      var plan = p.saldoInicial !== undefined ? planSaldoInicial(actual ? actual.id : '', p.saldoInicial, p.fechaSaldo) : null;
      var r = p.id ? update('Ministerios', p.id, d) : insert('Ministerios', Object.assign(d, { id: uid(), creadoEn: env.now() }));
      if (plan) aplicarSaldoInicial(user, r.id, plan);
      return r;
    }
    // Saldo inicial de un ministerio: un ingreso "Saldo inicial" en la fecha indicada (0 = sin saldo).
    // Si el ministerio ya trae varios saldos del historial importado, se corrigen desde sus movimientos.
    function planSaldoInicial(mid, montoP, fechaP) {
      var txt = String(montoP === null || montoP === undefined ? '' : montoP).trim();
      if (txt !== '' && !isFinite(Number(txt))) throw TesoError('Saldo inicial inválido');
      var monto = Math.round(Number(txt) || 0);
      if (monto < 0 || monto > MAX_MONTO) throw TesoError('Saldo inicial inválido');
      var saldos = mid ? all('MovimientosMinisterios').filter(function (x) { return x.ministerioId === mid && x.categoria === SALDO_INICIAL; }) : [];
      if (saldos.length > 1) {
        if (monto !== saldos.reduce(function (a, x) { return a + Number(x.monto); }, 0)) throw TesoError('Este ministerio tiene varios saldos iniciales del historial importado: corrígelos desde sus movimientos.');
        return { nada: true };
      }
      var actual = saldos[0] || null;
      if (!monto) return { quitar: actual };
      var fecha = String(fechaP || '').trim() || (actual ? actual.fecha : env.today());
      if (!isDate(fecha) || fecha > env.today() || fecha < '2000-01-01') throw TesoError('Fecha del saldo inicial inválida (no futura ni anterior a 2000)');
      return { actual: actual, monto: monto, fecha: fecha };
    }
    function aplicarSaldoInicial(user, mid, plan) {
      if (plan.nada) return;
      if (plan.quitar !== undefined) { if (plan.quitar) remove('MovimientosMinisterios', plan.quitar.id); return; }
      var now = env.now(), fecha = plan.fecha, mes = fecha.slice(0, 7);
      var d = { fecha: fecha, mes: mes, monto: plan.monto, descripcion: 'Saldo al ' + fecha.split('-').reverse().join('-'), actualizadoEn: now };
      if (plan.actual) update('MovimientosMinisterios', plan.actual.id, d);
      else insert('MovimientosMinisterios', Object.assign(d, { id: uid(), ministerioId: mid, tipo: 'ingreso', categoria: SALDO_INICIAL, archivoId: '', origen: 'importado', refId: 'saldo:' + mid + ':manual', creadoPor: user.id, creadoEn: now, actividadId: '' }));
      // el mes del saldo (anterior al actual) queda con la rendición aprobada, como al importar el historial,
      // para que se pueda transferir el ítem del mes siguiente sin forzar
      if (mes < env.today().slice(0, 7) && !rendicion(mid, mes)) {
        var soloSaldo = !all('MovimientosMinisterios').some(function (x) { return x.ministerioId === mid && x.mes === mes && x.categoria !== SALDO_INICIAL; });
        if (soloSaldo) insert('Rendiciones', { id: uid(), ministerioId: mid, mes: mes, estado: 'aprobada', comentarioLider: '', fechaEnvio: now, comentarioTesorero: 'Mes del saldo inicial', fechaRevision: now, revisadoPor: user.id });
      }
    }
    // Solo el administrador agrega, modifica o desactiva usuarios. Mientras no exista ningún administrador
    // activo, tesorero y pastor pueden hacerlo (para crear el primero).
    function hayAdminActivo() { return all('Usuarios').some(function (u) { return u.rol === 'admin' && toBool(u.activo); }); }
    function puedeGestionarUsuarios(user) { return user.rol === 'admin' || (ADMIN.indexOf(user.rol) >= 0 && !hayAdminActivo()); }
    function usuarioDesdeCorreo(email, id) {
      var base = String(email || '').split('@')[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9._-]+/g, '.').replace(/^[._-]+|[._-]+$/g, '').slice(0, 26);
      if (base.length < 3) base = (base + 'usuario').slice(0, 26);
      var usados = {};
      all('Usuarios').forEach(function (u) { if (u.id !== id) usados[u.usuario] = true; });
      var cand = base, n = 2;
      while (usados[cand]) cand = base + n++;
      return cand;
    }
    function saveUsuario(user, p) {
      if (!puedeGestionarUsuarios(user)) throw TesoError('Solo el administrador puede agregar, modificar o desactivar usuarios', 'FORBIDDEN');
      var usuario = String(p.usuario || '').trim().toLowerCase();
      // Con el ingreso con Google, quien no es administrador no necesita nombre de usuario para entrar:
      // si no viene, se genera desde su correo (juan.perez@gmail.com → juan.perez, juan.perez2…)
      if (!usuario && p.id) { var previoU = find('Usuarios', p.id); if (previoU) usuario = previoU.usuario; }
      if (!usuario && env.soloGoogle && p.rol !== 'admin') usuario = usuarioDesdeCorreo(p.email, p.id);
      if (!/^[a-z0-9._-]{3,30}$/.test(usuario)) throw TesoError('El usuario debe tener 3-30 caracteres (letras, números, punto o guion)');
      var nombre = String(p.nombre || '').trim();
      if (!nombre) throw TesoError('Ingresa el nombre');
      var rol = ROLES.indexOf(p.rol) >= 0 ? p.rol : 'lider';
      // un líder puede liderar varios ministerios (p. ej. Infantil y, junto a su cónyuge, Familia)
      // tesorero, pastor y administrador pueden además liderar ministerios ("También lidera", opcional)
      var listaMin = rol === 'lider' || ADMIN.indexOf(rol) >= 0 ? (Array.isArray(p.ministerioIds) ? p.ministerioIds : String(p.ministerioIds || (rol === 'lider' ? p.ministerioId : '') || '').split(',')).map(function (x) { return String(x).trim(); }).filter(Boolean) : [];
      listaMin = listaMin.filter(function (x, k) { return listaMin.indexOf(x) === k; });
      listaMin.forEach(function (x) { if (!find('Ministerios', x)) throw TesoError('Uno de los ministerios ya no existe'); });
      if (rol === 'lider' && !listaMin.length) throw TesoError('Asigna al menos un ministerio al líder');
      var ministerioId = listaMin[0] || '';
      var grupoId = rol === 'discipulado' ? String(p.grupoId || '') : '';
      if (rol === 'discipulado' && !find('GruposHogar', grupoId)) throw TesoError('Elige el grupo de discipulado de este líder');
      var dup = all('Usuarios').some(function (u) { return u.usuario === usuario && u.id !== p.id; });
      if (dup) throw TesoError('Ese nombre de usuario ya existe');
      var email = normalCorreo(p.email);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw TesoError('El correo no parece válido');
      var quedaActivo = p.activo === undefined ? true : toBool(p.activo);
      // correo alternativo (opcional): entra con cualquiera de los dos; ninguno puede estar en otro usuario
      var email2 = normalCorreo(p.email2);
      if (email2 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email2)) throw TesoError('El correo alternativo no parece válido');
      if (email2 && !email) { email = email2; email2 = ''; }
      if (env.soloGoogle && !email && rol !== 'admin' && quedaActivo) throw TesoError('Ingresa el correo de Google con que entrará esta persona');
      if (email2 && email2 === email) email2 = '';
      var usaCorreo = function (c) { return c && all('Usuarios').filter(function (u) { return u.id !== p.id && (normalCorreo(u.email) === c || normalCorreo(u.email2) === c); })[0]; };
      var dupMail = usaCorreo(email) || usaCorreo(email2);
      if (dupMail) throw TesoError('Ese correo ya lo usa ' + dupMail.nombre);
      var d = { nombre: nombre, usuario: usuario, rol: rol, ministerioId: ministerioId, ministerioIds: listaMin.join(','), grupoId: grupoId, email: email, email2: email2, activo: p.activo === undefined ? true : toBool(p.activo) };
      if (p.id === user.id && (!d.activo || ADMIN.indexOf(d.rol) < 0)) throw TesoError('No puedes quitarte a ti mismo el acceso completo ni desactivarte');
      if (p.id === user.id && user.rol === 'admin' && d.rol !== 'admin') throw TesoError('No puedes quitarte a ti mismo el rol de administrador: pídeselo a otro administrador');
      var pass = String(p.password || '');
      if (pass) {
        if (pass.length < PASS_MIN) throw TesoError('La contraseña debe tener al menos ' + PASS_MIN + ' caracteres');
        d.salt = uid();
        d.hash = hashPassword(pass, d.salt, env.crypto.sha256Hex);
        d.debeCambiarPass = true;
      }
      var r;
      if (p.id) r = update('Usuarios', p.id, d);
      else {
        // con Google, solo el administrador necesita contraseña (respaldo)
        if (!pass && (!env.soloGoogle || rol === 'admin')) throw TesoError('Define una contraseña inicial');
        r = insert('Usuarios', Object.assign(d, { id: uid(), creadoEn: env.now() }));
      }
      return publicUser(r);
    }
    // Eliminar un usuario: solo si no registró nada (si no, se pierde quién hizo cada registro: se desactiva)
    function deleteUsuario(user, p) {
      if (!puedeGestionarUsuarios(user)) throw TesoError('Solo el administrador puede eliminar usuarios', 'FORBIDDEN');
      var u = find('Usuarios', p.id);
      if (!u) throw TesoError('Ese usuario ya no existe');
      if (u.id === user.id) throw TesoError('No puedes eliminarte a ti mismo');
      if (u.rol === 'admin' && toBool(u.activo) && !all('Usuarios').some(function (x) { return x.id !== u.id && x.rol === 'admin' && toBool(x.activo); })) throw TesoError('Es el único administrador activo: crea otro antes de eliminarlo');
      var usado = Object.keys(TABLES).some(function (t) {
        if (t === 'Usuarios') return false;
        var cols = TABLES[t];
        if (cols.indexOf('creadoPor') < 0 && cols.indexOf('revisadoPor') < 0 && cols.indexOf('actualizadoPor') < 0) return false;
        return all(t).some(function (r) { return r.creadoPor === u.id || r.revisadoPor === u.id || r.actualizadoPor === u.id; });
      });
      if (usado) throw TesoError('Tiene registros hechos con su usuario: desmarca “Usuario activo” para quitarle el acceso y así se conserva quién registró cada cosa.');
      remove('Usuarios', u.id);
      return { id: u.id };
    }
    function saveConfig(user, p) {
      var guardar = function (k, v) {
        if (find('Config', k)) update('Config', k, { valor: v });
        else insert('Config', { id: k, valor: v });
      };
      // presupuesto mensual por categoría de gasto (solo informativo)
      if (p.presupuestoCategorias && typeof p.presupuestoCategorias === 'object') {
        var validas = aplanar(GRUPOS.gasto), pc = {};
        Object.keys(p.presupuestoCategorias).forEach(function (k) {
          if (validas.indexOf(k) < 0) return;
          var v = Math.round(Number(p.presupuestoCategorias[k]) || 0);
          if (v < 0 || v > MAX_MONTO) throw TesoError('Monto inválido en ' + k);
          if (v) pc[k] = v;
        });
        guardar('presupuestoCategorias', JSON.stringify(pc));
      }
      ['nombreIglesia', 'saldoInicial', 'fechaSaldoInicial'].forEach(function (k) {
        if (p[k] === undefined) return;
        guardar(k, k === 'saldoInicial' ? String(Math.round(Number(p[k]) || 0)) : String(p[k]));
      });
      // Presupuesto general: cada cambio rige desde un mes en adelante; los meses anteriores conservan el suyo
      if (p.presupuestoGeneral !== undefined || p.quitarPresupuestoDesde) {
        var hist = config().presupuestosGenerales.slice();
        if (p.quitarPresupuestoDesde) {
          if (String(p.quitarPresupuestoDesde) <= env.today().slice(0, 7)) throw TesoError('Solo se puede quitar un cambio programado (de un mes futuro). Para corregir el presupuesto vigente, guarda un monto nuevo desde el mes que corresponda.');
          hist = hist.filter(function (h) { return h.desde !== String(p.quitarPresupuestoDesde); });
        } else {
          var v = Math.round(Number(p.presupuestoGeneral) || 0);
          if (v < 0 || v > MAX_MONTO) throw TesoError('Presupuesto general inválido');
          var desde = String(p.presupuestoDesde || env.today().slice(0, 7));
          if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(desde)) throw TesoError('Elige desde qué mes rige el presupuesto');
          // el nuevo monto rige desde ese mes en adelante: reemplaza los cambios de ese mes o posteriores
          hist = hist.filter(function (h) { return h.desde < desde; });
          if (!hist.length && desde > '2000-01') hist.push({ desde: '2000-01', monto: 0 }); // antes: sin límite
          hist.push({ desde: desde, monto: v });
        }
        // sin cambios útiles (todo en 0) = sin presupuesto
        if (!hist.some(function (h) { return h.monto > 0; })) hist = [];
        guardar('presupuestosGenerales', JSON.stringify(hist));
        guardar('presupuestoGeneral', String(presupuestoVigente(hist, 0, env.today().slice(0, 7))));
      }
      return config();
    }

    // ---------------- Router ----------------
    var T = ADMIN;
    var ACTIONS = {
      login: { fn: login, pub: true, write: true },
      loginGoogle: { fn: loginGoogle, pub: true, write: true },
      // cuentas Microsoft (Hotmail, Outlook, Live): la función del servidor verifica la credencial igual que con Google
      loginMicrosoft: { fn: loginGoogle, pub: true, write: true },
      me: { fn: me, pending: true },
      cerrarSesiones: { fn: cerrarSesiones, pending: true, write: true },
      cambiarPassword: { fn: cambiarPassword, pending: true, write: true },
      getData: { fn: getData },
      addMovMinisterio: { fn: addMovMinisterio, write: true },
      updateMovMinisterio: { fn: updateMovMinisterio, write: true },
      deleteMovMinisterio: { fn: deleteMovMinisterio, write: true },
      enviarRendicion: { fn: enviarRendicion, write: true },
      retirarRendicion: { fn: retirarRendicion, write: true },
      getArchivo: { fn: getArchivo },
      revisarRendicion: { fn: revisarRendicion, role: T, write: true },
      transferirItem: { fn: transferirItem, role: T, write: true },
      anularTransferencia: { fn: anularTransferencia, role: T, write: true },
      transferirAMinisterio: { fn: transferirAMinisterio, role: T, write: true },
      anularAporte: { fn: anularAporte, role: T, write: true },
      addMovGeneral: { fn: addMovGeneral, role: T, write: true },
      addMovGeneralLote: { fn: addMovGeneralLote, role: T, write: true },
      updateMovGeneral: { fn: updateMovGeneral, role: T, write: true },
      deleteMovGeneral: { fn: deleteMovGeneral, role: T, write: true },
      importarMovimientos: { fn: importarMovimientos, role: T, write: true },
      importarMovimientosMinisterio: { fn: importarMovimientosMinisterio, role: T, write: true },
      saveMiembro: { fn: saveMiembro, role: MIEMBROS, write: true },
      deleteMiembro: { fn: deleteMiembro, role: ADMIN, write: true },
      unirMiembros: { fn: unirMiembros, role: ADMIN, write: true },
      importarMiembros: { fn: importarMiembros, role: MIEMBROS, write: true },
      completarMiembros: { fn: completarMiembros, role: MIEMBROS, write: true },
      saveDiezmo: { fn: saveDiezmo, role: T, write: true },
      saveDiezmosLote: { fn: saveDiezmosLote, role: T, write: true },
      importarDiezmos: { fn: importarDiezmos, role: T, write: true },
      deleteDiezmo: { fn: deleteDiezmo, role: T, write: true },
      saveIntegrante: { fn: saveIntegrante, role: CON_MINISTERIO, write: true },
      deleteIntegrante: { fn: deleteIntegrante, role: CON_MINISTERIO, write: true },
      agregarMiembrosIntegrantes: { fn: agregarMiembrosIntegrantes, role: ADMIN, write: true },
      saveAsistencia: { fn: saveAsistencia, role: ASISTENCIA, write: true },
      deleteAsistencia: { fn: deleteAsistencia, role: ASISTENCIA, write: true },
      saveAsistenciaMinisterio: { fn: saveAsistenciaMinisterio, role: ASIST_MIN.concat('tesorero'), write: true },
      deleteAsistenciaMinisterio: { fn: deleteAsistenciaMinisterio, role: ASIST_MIN.concat('tesorero'), write: true },
      saveVisita: { fn: saveVisita, role: ASISTENCIA, write: true },
      deleteVisita: { fn: deleteVisita, role: ASISTENCIA, write: true },
      saveGrupoHogar: { fn: saveGrupoHogar, role: ASISTENCIA, write: true },
      deleteGrupoHogar: { fn: deleteGrupoHogar, role: ASISTENCIA, write: true },
      savePersonaHogar: { fn: savePersonaHogar, role: ASIST_HOGAR, write: true },
      deletePersonaHogar: { fn: deletePersonaHogar, role: ASIST_HOGAR, write: true },
      saveAsistenciaHogar: { fn: saveAsistenciaHogar, role: ASIST_HOGAR, write: true },
      deleteAsistenciaHogar: { fn: deleteAsistenciaHogar, role: ASIST_HOGAR, write: true },
      saveActividad: { fn: saveActividad, role: CON_MINISTERIO, write: true },
      deleteActividad: { fn: deleteActividad, role: CON_MINISTERIO, write: true },
      cerrarActividad: { fn: cerrarActividad, role: T, write: true },
      reabrirActividad: { fn: reabrirActividad, role: T, write: true },
      setConfirmados: { fn: setConfirmados, role: CON_MINISTERIO, write: true },
      registrarPagoCuota: { fn: registrarPagoCuota, role: CON_MINISTERIO, write: true },
      anularPagoCuota: { fn: anularPagoCuota, role: CON_MINISTERIO, write: true },
      saveInscripcionGeneral: { fn: saveInscripcionGeneral, role: T, write: true },
      deleteInscripcionGeneral: { fn: deleteInscripcionGeneral, role: T, write: true },
      saveMinisterio: { fn: saveMinisterio, role: T, write: true },
      saveUsuario: { fn: saveUsuario, role: T, write: true },
      deleteUsuario: { fn: deleteUsuario, role: T, write: true },
      saveConfig: { fn: saveConfig, role: T, write: true },
      confirmarCelular: { fn: confirmarCelular, role: T, write: true },
      saveCompromiso: { fn: saveCompromiso, role: T, write: true },
      deleteCompromiso: { fn: deleteCompromiso, role: T, write: true },
      saveAporteTemplo: { fn: saveAporteTemplo, role: T, write: true },
      saveAportesTemploLote: { fn: saveAportesTemploLote, role: T, write: true },
      deleteAporteTemplo: { fn: deleteAporteTemplo, role: T, write: true },
      saveProTemplo: { fn: saveProTemplo, role: T, write: true },
      quitarAportesTemploDeCaja: { fn: quitarAportesTemploDeCaja, role: ['admin', 'tesorero'], write: true },
      actualizarCategoriasGasto: { fn: actualizarCategoriasGasto, role: ['admin', 'tesorero'], write: true },
      // historial de modificaciones (en Supabase lo responde la función del servidor con teso_cambios)
      getCambios: { fn: getCambios, role: T }
    };

    function handle(action, payload, token) {
      memo = {}; // cada consulta parte leyendo los datos actuales
      registro = null;
      try {
        var a = ACTIONS[action];
        if (!a) throw TesoError('Acción desconocida: ' + action);
        var user = a.pub ? null : verifyToken(token);
        if (user && user.debeCambiarPass && !a.pending) throw TesoError('Debes cambiar tu contraseña antes de continuar', 'CHANGE_PASS');
        if (a.role && a.role.indexOf(user.rol) < 0) throw TesoError('No tienes permiso para esta acción', 'FORBIDDEN');
        // las modificaciones quedan registradas con el usuario que las hizo
        if (a.write && user) registro = { usuarioId: user.id, usuario: user.nombre, rol: user.rol, detalle: [], ids: [], n: 0 };
        var data = a.fn(user, payload || {});
        guardarRegistro(action);
        registro = null;
        return { ok: true, data: data };
      } catch (e) {
        registro = null;
        // Errores propios (TesoError, con código): se muestra el mensaje. Otros (Drive, Sheets, etc.):
        // se registran en el servidor y la página recibe un mensaje genérico sin detalles internos.
        if (!e || !e.code) {
          try { console.error(action, e && e.stack ? e.stack : e); } catch (x) { /* sin consola */ }
          return { ok: false, error: 'Ocurrió un error inesperado. Intenta de nuevo en unos minutos.', code: 'ERR' };
        }
        return { ok: false, error: e.message, code: e.code };
      }
    }

    return {
      handle: handle,
      isWrite: function (a) { return !!(ACTIONS[a] && ACTIONS[a].write); },
      // historial leído aparte por el servidor (teso_cambios): se quita lo que ese rol no puede ver
      limpiarCambios: limpiarCambios,
      // Uso interno del servidor (no accesible desde la página)
      interno: {
        // Quien tiene cónyuge registrado (vínculo en ambos sentidos) queda casado; "conviviente" ya no existe:
        // pasa a casado si tiene cónyuge, si no queda sin dato
        corregirEstadosCiviles: function () {
          var porId = {}, n = 0;
          all('Miembros').forEach(function (m) { porId[m.id] = m; });
          Object.keys(porId).forEach(function (id) {
            var m = porId[id], c = m.conyugeId && porId[m.conyugeId];
            var casado = !!(c && c.conyugeId === m.id) && m.estado !== 'fallecido' && c.estado !== 'fallecido';
            var nuevo = casado ? 'casado' : (m.estadoCivil === 'conviviente' ? (c && c.conyugeId === m.id ? 'casado' : '') : m.estadoCivil || '');
            if (nuevo !== (m.estadoCivil || '')) { update('Miembros', m.id, { estadoCivil: nuevo }); n++; }
          });
          return n;
        },
        resumen: function () {
          var porMes = {};
          all('MovimientosGenerales').forEach(function (m) { var k = m.mes + ' ' + m.origen; porMes[k] = (porMes[k] || 0) + 1; });
          var c = config();
          return { porMes: porMes, saldoInicial: c.saldoInicial, fechaSaldoInicial: c.fechaSaldoInicial, tesoreros: all('Usuarios').filter(function (u) { return u.rol === 'tesorero'; }).length };
        },
        importarComoTesorero: function (p) {
          var u = all('Usuarios').filter(function (x) { return ADMIN.indexOf(x.rol) >= 0 && x.activo; })[0];
          if (!u) throw TesoError('No hay tesorero activo');
          return importarMovimientos(u, p);
        }
      }
    };
  }

  return {
    TABLES: TABLES,
    NUMERIC: NUMERIC,
    CATEGORIAS: CATEGORIAS,
    GRUPOS: GRUPOS,
    SIN_GRUPO: SIN_GRUPO,
    grupoDe: grupoDe,
    RESERVADAS: RESERVADAS,
    categoriaGastoNueva: categoriaGastoNueva,
    CUOTA: CUOTA,
    MEDIOS: MEDIOS,
    hashPassword: hashPassword,
    prevMonth: prevMonth,
    nextMonth: nextMonth,
    labelMes: labelMes,
    presupuestoVigente: presupuestoVigente,
    ROLES: ROLES,
    ADMIN: ADMIN,
    pesos: pesos,
    create: create
  };
})();
