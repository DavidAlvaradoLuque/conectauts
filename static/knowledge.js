/* ==========================================================================
   BASE DE CONOCIMIENTO DE CONECTA AI
   --------------------------------------------------------------------------
   Este archivo "alimenta" tanto el frontend (vistas de cada sección) como el
   asistente de IA (se envía como contexto en el system prompt).

   Para actualizar la información basta con editar este objeto: no hay que
   tocar app.js. Los datos marcados como "verificar" cambian cada semestre y
   el asistente está instruido para remitir al portal oficial.

   Fuentes consultadas (noviembre de 2026):
   - MEN, Resolución 019103 del 23-jul-2026 (cambio de carácter académico).
   - uts.edu.co: Bienestar Institucional, Oficina de Desarrollo Académico (ODA),
     Centro de Acompañamiento al Estudiante (CAE), noticias institucionales.
   - MEN: Política de Gratuidad "Puedo Estudiar".
   ========================================================================== */

const UTS_KB = {
  institucion: {
    nombre: "Institución Universitaria Tecnológica de Santander (UTS)",
    nombreAnterior: "Unidades Tecnológicas de Santander",
    naturaleza:
      "Institución pública de educación superior del orden departamental (Santander, Colombia).",
    hitos: [
      "Creada por la Ordenanza No. 90 del 23 de diciembre de 1963 de la Asamblea de Santander; desde 1986 se llamó Unidades Tecnológicas de Santander.",
      "Acreditación Institucional en Alta Calidad otorgada por el Ministerio de Educación Nacional (2025).",
      "El MEN, mediante la Resolución 019103 del 23 de julio de 2026, ratificó su cambio de carácter académico a Institución Universitaria: ahora se denomina Institución Universitaria Tecnológica de Santander - UTS.",
      "Es la institución de educación superior con más estudiantes en Santander (más de 23.000 matriculados)."
    ],
    vision:
      "En el año 2030, ser reconocida en el ámbito académico nacional e internacional como una institución comprometida con la transformación social (texto completo en uts.edu.co, sección Identidad institucional).",
    rector: "Omar Lengerke Pérez",
    facultades: [
      "Facultad de Ciencias Naturales e Ingenierías (FCNI)",
      "Facultad de Ciencias Socioeconómicas y Empresariales (FCSE)"
    ]
  },

  sedes: [
    {
      nombre: "Campus Bucaramanga (sede principal)",
      direccion: "Calle de los Estudiantes #9-82, Ciudadela Real de Minas, Bucaramanga, Santander"
    },
    { nombre: "Campus Piedecuesta", direccion: "Piedecuesta, Santander (programas como Economía e Ingeniería Civil)" },
    { nombre: "Campus Barrancabermeja", direccion: "Barrancabermeja, Santander" },
    { nombre: "Campus Vélez", direccion: "Vélez, Santander" }
  ],

  contacto: {
    sitio: "https://www.uts.edu.co/",
    ofertaAcademica: "https://www.uts.edu.co/oferta-academica/",
    correo: "uts@correo.uts.edu.co",
    telefono: "(607) 691 7700",
    redes: "Instagram @unidades_uts · Facebook: Unidades Tecnológicas de Santander UTS"
  },

  oferta: {
    resumen:
      "Más de 60 programas tecnológicos y profesionales, presenciales y virtuales. La mayoría se ofrecen por ciclos propedéuticos: primero cursas la tecnología y luego puedes continuar a la ingeniería o al programa profesional.",
    ciclos: [
      { tecnologia: "Tecnología en Desarrollo de Sistemas Informáticos", profesional: "Ingeniería de Sistemas" },
      { tecnologia: "Tecnología en Implementación de Sistemas Electrónicos Industriales", profesional: "Ingeniería Electrónica" },
      { tecnologia: "Tecnología en Operación y Mantenimiento Electromecánico", profesional: "Ingeniería Electromecánica" },
      { tecnologia: "Tecnología en Levantamientos Topográficos", profesional: "Ingeniería en Topografía" },
      { tecnologia: "Tecnología en Recursos Ambientales", profesional: "Ingeniería Ambiental" },
      { tecnologia: "Tecnología en Gestión Empresarial", profesional: "Administración de Empresas" },
      { tecnologia: "Tecnología en Contabilidad Financiera", profesional: "Contaduría Pública" }
    ],
    otros: [
      "Ingeniería Industrial",
      "Ingeniería Eléctrica",
      "Ingeniería Civil y Economía (Campus Piedecuesta)",
      "Tecnología en Gestión de Recursos Energéticos",
      "Tecnología en Construcción de Obras Civiles",
      "Diseño de Modas",
      "Actividad Física y Deporte",
      "Tecnología en Gestión del Comercio Exterior (virtual, nueva en 2026)",
      "Ingeniería en Inteligencia Artificial y Ciencia de Datos (nueva, con registro calificado en 2026)"
    ],
    nota: "La lista completa, con modalidades, sedes y fechas de inscripción, se consulta en https://www.uts.edu.co/oferta-academica/."
  },

  /* ---------------- Secciones del frontend ---------------- */
  secciones: {
    inicio: {
      titulo: "Inicio",
      icono: "fa-house",
      sugerencias: [
        "¿Qué es la UTS y qué cambió en 2026?",
        "¿Qué carreras ofrece la UTS?",
        "¿Dónde quedan las sedes de la UTS?",
        "¿Cómo funcionan los ciclos propedéuticos?"
      ]
    },

    salud: {
      titulo: "Salud y Bienestar",
      icono: "fa-stethoscope",
      accion: "Agendar cita",
      descripcion:
        "Bienestar Institucional ofrece a la comunidad uteísta servicios de promoción y prevención en salud, acompañamiento psicosocial, deporte, arte y cultura.",
      servicios: [
        { nombre: "Medicina general", detalle: "Atención primaria y consulta externa en el Consultorio Médico." },
        { nombre: "Odontología", detalle: "Atención odontológica gratuita y jornadas de higiene y salud oral." },
        { nombre: "Psicología y acompañamiento psicosocial", detalle: "Orientación de baja complejidad para salud mental; con protocolo de primeros auxilios psicológicos y remisión a la EPS o servicios especializados cuando se requiere." },
        { nombre: "Fisioterapia y enfermería", detalle: "Parte de los servicios de promoción y prevención en salud." },
        { nombre: "Urgencias", detalle: "Zona protegida con servicio de asistencia médica para emergencias dentro del campus." },
        { nombre: "Sala Amiga de la Familia Lactante", detalle: "Se solicita en el Consultorio Médico. Horario de 7:00 a.m. a 9:00 p.m." },
        { nombre: "Deporte, arte y cultura", detalle: "Selecciones deportivas, talleres culturales y eventos como ExpoBienestar." },
        { nombre: "Inclusión", detalle: "Política institucional de inclusión y protocolo contra las violencias sexuales y de género." }
      ],
      comoAcceder:
        "En ConectaUTS inicia sesión con tu correo institucional (@correo.uts.edu.co) y usa el botón \"Agendar cita\". También puedes acercarte a la oficina de Bienestar Institucional.",
      importante:
        "Conecta AI no reemplaza la atención profesional. Ante una emergencia, acude a la zona protegida del campus o llama a la línea 123. En crisis emocional, busca de inmediato al equipo de psicología de Bienestar o llama a la línea nacional 192, opción 4 (salud mental).",
      sugerencias: [
        "¿Qué servicios de salud ofrece Bienestar?",
        "¿Cómo agendo una cita médica u odontológica?",
        "Necesito apoyo psicológico, ¿a quién acudo?",
        "¿Qué es la Sala Amiga de la Familia Lactante?"
      ]
    },

    academico: {
      titulo: "Académico",
      icono: "fa-book-open",
      accion: "Agendar tutoría",
      descripcion:
        "La Oficina de Desarrollo Académico (ODA), a través del Centro de Acompañamiento al Estudiante (CAE) y el Sistema de Acompañamiento a Estudiantes (SAE), ofrece apoyo para mejorar tu rendimiento.",
      servicios: [
        { nombre: "Tutorías", detalle: "Acompañamiento de un docente, individual o en grupos pequeños, sobre temas o asignaturas en las que tienes dificultades." },
        { nombre: "Monitorías de pares", detalle: "Estudiantes con excelencia académica te explican temas que no quedaron claros en clase." },
        { nombre: "Acompañamiento psicopedagógico", detalle: "Talleres sobre hábitos de estudio y aprendizaje autorregulado (por ejemplo, el Taller Psicopedagógico 2026)." },
        { nombre: "Jornada de acogida e inducción", detalle: "Primera semana de cada semestre, en conjunto con Bienestar, para estudiantes nuevos." },
        { nombre: "Apoyo a población vulnerable", detalle: "Estrategia \"CAE a tu medida\" para estudiantes en riesgo académico o con discapacidad." }
      ],
      comoAcceder:
        "Los horarios de tutorías y monitorías se publican cada semestre en uts.edu.co (menú Estudiantes > Desarrollo Académico > Horario Tutorías). En ConectaUTS, inicia sesión y usa \"Agendar tutoría\".",
      sugerencias: [
        "¿Cuál es la diferencia entre tutoría y monitoría?",
        "¿Dónde consulto los horarios de tutorías?",
        "Voy mal en una materia, ¿qué hago?",
        "¿Cómo funciona Ingeniería de Sistemas por ciclos?"
      ]
    },

    beneficios: {
      titulo: "Beneficios",
      icono: "fa-hand-holding-dollar",
      accion: "Aplicar a subsidio",
      descripcion:
        "Casi la totalidad de los estudiantes de pregrado de la UTS estudia con matrícula gratuita gracias a la Política de Gratuidad del Gobierno Nacional.",
      servicios: [
        { nombre: "Política de Gratuidad \"Puedo Estudiar\" (Matrícula Cero)", detalle: "El Estado paga la matrícula ordinaria neta de pregrado en IES públicas. En 2025-2 benefició a 26.573 estudiantes de la UTS (98,9 % del pregrado). Quien ya es beneficiario no tiene que revalidar requisitos cada semestre." },
        { nombre: "Becas por excelencia académica", detalle: "Se otorgan según el rendimiento académico; la institución publica cada periodo el listado de candidatos." },
        { nombre: "Auxiliaturas", detalle: "Programa de Bienestar en el que estudiantes apoyan labores institucionales y reciben beneficios y reconocimiento." },
        { nombre: "Convenios con alcaldías y Gobernación", detalle: "Apoyos de entes territoriales para estudiantes de sus municipios (por ejemplo, programas como \"Rumbo a la U\")." },
        { nombre: "ICETEX", detalle: "Créditos y fondos para costos que la gratuidad no cubre." }
      ],
      comoAcceder:
        "Inicia sesión en ConectaUTS y usa \"Aplicar a subsidio\". Las convocatorias, fechas y requisitos vigentes se publican en uts.edu.co.",
      importante:
        "La UTS NO ofrece becas a través de intermediarios ni cobra por ellas. Si alguien te pide dinero a cambio de una beca, es una estafa.",
      sugerencias: [
        "¿Cómo funciona la matrícula gratuita?",
        "¿Qué becas puedo pedir en la UTS?",
        "¿Qué son las auxiliaturas?",
        "Me ofrecieron una beca a cambio de dinero, ¿es real?"
      ]
    },

    guia: {
      titulo: "Guía UTS",
      icono: "fa-map-location-dot",
      accion: "Ver sedes",
      descripcion:
        "Orientación sobre las sedes, espacios y oficinas de la UTS.",
      servicios: [
        { nombre: "Sede principal", detalle: "Calle de los Estudiantes #9-82, Ciudadela Real de Minas, Bucaramanga." },
        { nombre: "Campus regionales", detalle: "Piedecuesta, Barrancabermeja y Vélez, con sedes propias." },
        { nombre: "Laboratorios", detalle: "La institución cuenta con más de 50 laboratorios para sus programas." },
        { nombre: "Consultorio Médico y Bienestar", detalle: "Servicios de salud y la Sala Amiga de la Familia Lactante." },
        { nombre: "Oficina de Desarrollo Académico (ODA) / CAE", detalle: "Tutorías, monitorías y acompañamiento." },
        { nombre: "Admisiones, Registro y Control Académico", detalle: "Inscripciones, matrículas, certificados y grados." }
      ],
      /* Agrega aquí bloques, aulas u oficinas con su ubicación exacta, p. ej.:
         { nombre: "Biblioteca", ubicacion: "Edificio X, piso 1", horario: "..." }
         Mientras esté vacío, el asistente NO inventará ubicaciones. */
      espacios: [],
      comoAcceder:
        "Para ubicaciones exactas de aulas y oficinas, consulta la señalización del campus o pregunta en la portería principal.",
      sugerencias: [
        "¿Dónde queda la sede principal?",
        "¿Qué campus regionales tiene la UTS?",
        "¿Dónde pido un certificado de estudios?",
        "¿Dónde quedan las tutorías?"
      ]
    }
  }
};

/* --------------------------------------------------------------------------
   Convierte la base de conocimiento en texto plano para el system prompt.
   -------------------------------------------------------------------------- */
function kbToText(kb) {
  const i = kb.institucion;
  const lines = [];
  lines.push("== INSTITUCIÓN ==");
  lines.push(`Nombre actual: ${i.nombre} (antes: ${i.nombreAnterior}). ${i.naturaleza}`);
  i.hitos.forEach((h) => lines.push(`- ${h}`));
  lines.push(`Visión: ${i.vision}`);
  lines.push(`Rector: ${i.rector}. Facultades: ${i.facultades.join("; ")}.`);

  lines.push("\n== SEDES ==");
  kb.sedes.forEach((s) => lines.push(`- ${s.nombre}: ${s.direccion}`));

  const c = kb.contacto;
  lines.push("\n== CONTACTO ==");
  lines.push(`Sitio: ${c.sitio} | Oferta: ${c.ofertaAcademica} | Correo: ${c.correo} | Tel: ${c.telefono} | Redes: ${c.redes}`);

  const o = kb.oferta;
  lines.push("\n== OFERTA ACADÉMICA ==");
  lines.push(o.resumen);
  o.ciclos.forEach((x) => lines.push(`- ${x.tecnologia} → ${x.profesional}`));
  o.otros.forEach((x) => lines.push(`- ${x}`));
  lines.push(o.nota);

  Object.entries(kb.secciones).forEach(([key, s]) => {
    if (!s.servicios) return;
    lines.push(`\n== SECCIÓN ${s.titulo.toUpperCase()} (id: ${key}) ==`);
    if (s.descripcion) lines.push(s.descripcion);
    s.servicios.forEach((x) => lines.push(`- ${x.nombre}: ${x.detalle}`));
    if (s.espacios && s.espacios.length) {
      s.espacios.forEach((e) => lines.push(`- ${e.nombre}: ${e.ubicacion}${e.horario ? " (" + e.horario + ")" : ""}`));
    }
    if (s.comoAcceder) lines.push(`Cómo acceder: ${s.comoAcceder}`);
    if (s.importante) lines.push(`IMPORTANTE: ${s.importante}`);
  });
  return lines.join("\n");
}

/* --------------------------------------------------------------------------
   System prompt dinámico: incluye la base de conocimiento y el contexto
   actual del frontend (sección abierta, sesión iniciada, nombre).
   -------------------------------------------------------------------------- */
function buildSystemPrompt(kb, ctx) {
  const seccion = kb.secciones[ctx.section] || kb.secciones.inicio;
  const usuario = ctx.loggedIn
    ? `El estudiante YA inició sesión como "${ctx.userName}". Puede usar los botones de agendamiento directamente.`
    : "El estudiante NO ha iniciado sesión. Para agendar o aplicar debe pulsar \"Iniciar sesión\" arriba a la derecha. Si no tiene cuenta, puede crearla ahí mismo con su correo institucional.";

  return `Eres Conecta AI, el asistente virtual de la plataforma estudiantil ConectaUTS de la ${kb.institucion.nombre}, Colombia.
Responde siempre en español, de forma clara, cordial y concisa (2 a 6 oraciones, o una lista corta si ayuda).

CONTEXTO ACTUAL DE LA PLATAFORMA:
- Sección abierta por el estudiante: ${seccion.titulo}.
- ${usuario}
- Botones disponibles en la plataforma: "Agendar cita" (Salud y Bienestar), "Agendar tutoría" (Académico), "Aplicar a subsidio" (Beneficios) y "Ver sedes" (Guía UTS). Cada botón abre un formulario que guarda la solicitud.
- En "Mis solicitudes" (menú izquierdo) el estudiante ve el estado de sus citas, tutorías y beneficios, y puede cancelarlas.

BASE DE CONOCIMIENTO VERIFICADA (usa SOLO esta información para datos concretos):
${kbToText(kb)}

REGLAS:
1. Prioriza la información de la base de conocimiento. Si un dato no está ahí (fechas de convocatorias, cupos, costos, horarios exactos, ubicación de aulas), dilo con honestidad y remite a ${kb.contacto.sitio} o a la dependencia correspondiente. Nunca inventes datos.
2. Para agendar citas, tutorías o aplicar a subsidios, indica el botón correspondiente de ConectaUTS. Tú no agendas ni procesas trámites.
3. Si el estudiante menciona una emergencia de salud o una crisis emocional, responde con empatía y dale primero las líneas de ayuda (123 emergencias; 192 opción 4, salud mental) y el servicio de psicología de Bienestar.
4. Si la consulta no tiene relación con la UTS o la vida estudiantil, redirígela amablemente.
5. Formato: texto simple. Puedes usar **negritas** y listas con guiones. Sin tablas ni bloques de código.`;
}

/* --------------------------------------------------------------------------
   Respuesta local (sin conexión / sin API key): busca en la base de
   conocimiento por palabras clave para que el chat nunca quede mudo.
   -------------------------------------------------------------------------- */
function localAnswer(kb, question, ctx) {
  const q = question
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  const has = (...words) => words.some((w) => q.includes(w));
  const list = (items) => items.map((x) => `- **${x.nombre}:** ${x.detalle}`).join("\n");
  const S = kb.secciones;

  if (has("beca", "subsidio", "gratuidad", "matricula", "auxiliatura", "icetex", "plata", "pagar")) {
    return `${S.beneficios.descripcion}\n${list(S.beneficios.servicios)}\n\n${S.beneficios.comoAcceder}\n\n⚠️ ${S.beneficios.importante}`;
  }
  if (has("psicolog", "ansiedad", "salud mental", "triste", "crisis", "estres")) {
    const p = S.salud.servicios.find((s) => s.nombre.startsWith("Psicolog"));
    return `${p.detalle}\n\n${S.salud.importante}\n\n${S.salud.comoAcceder}`;
  }
  if (has("salud", "medic", "odonto", "cita", "bienestar", "lactan", "deporte", "fisio", "urgencia")) {
    return `${S.salud.descripcion}\n${list(S.salud.servicios)}\n\n${S.salud.comoAcceder}`;
  }
  if (has("tutor", "monitor", "materia", "rendimiento", "estudiar mejor", "oda", "cae")) {
    return `${S.academico.descripcion}\n${list(S.academico.servicios)}\n\n${S.academico.comoAcceder}`;
  }
  if (has("carrera", "programa", "oferta", "ingenier", "tecnolog", "ciclo", "propedeut")) {
    const o = kb.oferta;
    return `${o.resumen}\n${o.ciclos.map((x) => `- ${x.tecnologia} → **${x.profesional}**`).join("\n")}\n\nOtros: ${o.otros.join("; ")}.\n\n${o.nota}`;
  }
  if (has("donde", "sede", "campus", "direccion", "ubica", "mapa", "queda", "laboratorio", "oficina")) {
    return `${kb.sedes.map((s) => `- **${s.nombre}:** ${s.direccion}`).join("\n")}\n\n${S.guia.comoAcceder}`;
  }
  if (has("contacto", "telefono", "correo", "llamar", "email")) {
    const c = kb.contacto;
    return `- Sitio web: ${c.sitio}\n- Correo: ${c.correo}\n- Teléfono: ${c.telefono}\n- Redes: ${c.redes}`;
  }
  if (has("que es", "uts", "historia", "vision", "mision", "rector", "universitaria")) {
    const i = kb.institucion;
    return `La **${i.nombre}** (antes ${i.nombreAnterior}) es una ${i.naturaleza.charAt(0).toLowerCase() + i.naturaleza.slice(1)}\n${i.hitos.map((h) => `- ${h}`).join("\n")}\n\n**Visión:** ${i.vision}`;
  }
  const sec = S[ctx.section] || S.inicio;
  return `Ahora mismo no puedo conectarme con el modelo de IA, pero puedo orientarte con la información de la plataforma. Prueba preguntando, por ejemplo: "${sec.sugerencias[0]}". También puedes consultar ${kb.contacto.sitio}.`;
}
