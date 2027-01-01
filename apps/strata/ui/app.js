/**
 * Strata 9.5 — Lógica modular del entorno de escritura por capas
 * Conectado a main.py (QWebChannel + servidor HTTP local) y persistencia en config_usuario.json.
 */

/* ==========================================================================
   1. ICONOS VECTORIALES LUCIDE (100% SVG, CERO EMOJIS)
   ========================================================================== */
/* User-authored text is excluded. Catalog keys stay Spanish so existing actions
   and persisted values do not depend on the displayed UI language. */
window.StrataI18n=(()=>{
  const pairs=`Inicio|Home
Archivo|File
Insertar|Insert
Disposición (Hoja)|Page Layout
Referencias e Investigación|References & Research
Capas y Estructura|Layers & Structure
Portapapeles|Clipboard
Pegar|Paste
Cortar|Cut
Copiar|Copy
Copiar formato|Format painter
Deshacer|Undo
Rehacer|Redo
Fuente|Font
Párrafo|Paragraph
Negrita|Bold
Cursiva|Italic
Subrayado|Underline
Tachado|Strikethrough
Superíndice|Superscript
Subíndice|Subscript
Color de texto|Text color
Resaltado|Highlight
Limpiar formato|Clear formatting
Alinear a la izquierda|Align left
Centrar|Center
Alinear a la derecha|Align right
Justificar|Justify
Lista con viñetas|Bulleted list
Lista numerada|Numbered list
Aumentar sangría|Increase indent
Disminuir sangría|Decrease indent
Interlineado|Line spacing
Estilos|Styles
Estilo de bloque|Block style
Normal|Normal
Título 1|Heading 1
Título 2|Heading 2
Título 3|Heading 3
Cita|Quote
Cita en bloque|Block quote
Código|Code
Recortes|Clippings
Recortar al cajón|Clip selection
✂ Recortar al cajón|✂ Clip selection
Abrir cajón|Open clippings
Utilidades|Utilities
Buscar y reemplazar|Find and replace
Buscar y reemplazar (Ctrl+F / Ctrl+H)|Find and replace (Ctrl+F / Ctrl+H)
Buscar|Find
Reemplazar|Replace
Reemplazar todo|Replace all
Reemplazar por…|Replace with…
Buscar en el capítulo…|Find in chapter…
Coincidir mayúsculas|Match case
Palabras completas|Whole words
Anterior|Previous
Siguiente|Next
Leer en voz alta|Read aloud
Detener lectura|Stop reading
Rayos X|X-ray
Revisión|Review
Línea de tiempo|Timeline
Línea de Tiempo|Timeline
Mapa de nodos|Node map
Lienzo libre|Free canvas
Lienzo libre / Tender|Free canvas / Clothesline
Volver a Capa Base|Return to Base Layer
Volver a Capa Base / Desactivar capa activa (Esc)|Return to Base Layer / Deactivate layer (Esc)
Auditor de rigor|Research auditor
Nueva capa|New layer
Bloque intercalado|Inline block
Asignar resaltado|Assign highlight
Capas dentro de la hoja|Layers within the page
Planificación|Planning
Volver al texto|Return to text
Formato de página|Page format
Márgenes, papel y columnas|Margins, paper and columns
Estudio de personalización|Personalization studio
Índice|Contents
Tabla de contenido|Table of contents
Actualizar índice|Update contents
Referencias|References
Cita / Nota al pie|Citation / Footnote
Biblioteca de citas|Citation library
Generar bibliografía|Generate bibliography
Norma bibliográfica|Citation style
APA 7ma Edición|APA 7th Edition
Ocultar herramientas|Hide tools
Mostrar herramientas|Show tools
Grupo de herramientas|Tool group
CAPAS|LAYERS
CAPAS Y NOTAS|LAYERS & NOTES
TEXTO FINAL|FINAL TEXT
GENERAL|GENERAL
WIKI Y FUENTES|WIKI & SOURCES
📄 CAPÍTULOS|📄 CHAPTERS
📚 WIKI Y FUENTES|📚 WIKI & SOURCES
🎨 PIZARRAS|🎨 BOARDS
Toda la Wiki|All Wiki
Bibliografía|Bibliography
＋ Nuevo capítulo|＋ New chapter
Volver a capítulos|Back to chapters
Cerrar canal Wiki|Close Wiki channel
Mostrar u ocultar navegación|Toggle navigation
Navegación del estudio|Studio navigation
Proyectos y espacios|Projects & spaces
Buscar fichas, datos o fuentes…|Search entries, data or sources…
Enfoque de la Wiki|Wiki focus
Todas|All
Nueva ficha|New entry
Editar ficha|Edit entry
Resumen y Foto|Summary & Photo
Atributos / Datos|Attributes / Data
Relaciones|Relationships
Notas y Extractos|Notes & Excerpts
Evidencias recopiladas|Collected evidence
Sin evidencias todavía.|No evidence yet.
Nombre|Name
Descripción|Description
Categoría|Category
Tipo|Type
Imagen|Image
Cambiar imagen|Change image
Quitar imagen|Remove image
Agregar propiedad|Add property
Propiedad|Property
Valor|Value
Fuente / Autor:|Source / Author:
Fecha / Año:|Date / Year:
Fuente / Autor|Source / Author
Fecha / Año|Date / Year
Autor|Author
Año|Year
Notas|Notes
Agregar relación|Add relationship
Guardar|Save
Guardar cambios|Save changes
No guardar|Don't save
Cancelar|Cancel
Cerrar|Close
Eliminar|Delete
Restaurar|Restore
Duplicar|Duplicate
Renombrar|Rename
Editar|Edit
Agregar|Add
Aceptar|Accept
Continuar|Continue
Guardar nota|Save note
Texto de la anotación|Annotation text
Editar anotación de capa|Edit layer annotation
Notas al margen|Margin notes
Borrador / Texto intercalado|Draft / Inline text
Marcador de evidencia|Evidence marker
Nueva anotación|New annotation
Opacidad|Opacity
Visibilidad|Visibility
Color|Color
Ícono|Icon
Color e ícono|Color & icon
Color e ícono de la capa|Layer color & icon
Texto|Text
Título|Title
Capítulo|Chapter
Página|Page
Nueva sección / capítulo|New section / chapter
Pizarra de Estructura|Structure Board
Volver a la hoja|Back to page
Arrastra las tarjetas para reordenar capítulos o secciones. Haz clic en una tarjeta para abrirla en el editor.|Drag cards to reorder chapters or sections. Click a card to open it in the editor.
Eliminar página|Delete page
Vista paralela|Parallel view
Cerrar vista paralela|Close parallel view
Nuevo en blanco|New blank project
Nuevo manuscrito|New manuscript
Abrir archivo…|Open file…
Abrir archivo...|Open file...
Abrir proyecto|Open project
Abrir proyecto…|Open project…
Importar Word (.docx)…|Import Word (.docx)…
Nuevo proyecto|New project
Crear en blanco|Create blank project
Título para el nuevo proyecto (opcional)…|Title for the new project (optional)…
Tus Proyectos Recientes|Your Recent Projects
Tus proyectos recientes|Your recent projects
Crear Nuevo / Plantillas|Create New / Templates
Mostrar Inicio al abrir|Show Home on startup
Retoma cualquier investigación o manuscrito exactamente donde lo dejaste. Usa el menú ⋯ para fijar, duplicar o renombrar.|Resume any research or manuscript exactly where you left off. Use the ⋯ menu to pin, duplicate or rename.
Buscar por título o contenido…|Search by title or content…
Ver ubicación en el disco|Show in file manager
Personalizar Inicio|Customize Home
Modo relax|Relax mode
Volver a Inicio · Esc|Back to Home · Esc
Estudio editorial, investigación académica y escritura modular por capas|Editorial studio, academic research and modular writing with layers
Racha de escritura|Writing streak
Calendario de metas|Goal calendar
Accesos rápidos|Quick access
Notas rápidas|Quick notes
Una idea para retomar al volver…|An idea to pick up when you return…
Meta de hoy completada|Today's goal completed
Configurar meta|Configure goal
Amigos y Ligas|Friends & Leagues
Abrir Amigos y Ligas|Open Friends & Leagues
Comparte metas, consulta la liga semanal y activa una racha de dúo.|Share goals, check the weekly league and start a duo streak.
Gestión local|Local management
Conectar / sincronizar Supabase|Connect / sync Supabase
Actualizar|Refresh
Actualizando…|Refreshing…
Código de amigo|Friend code
Nombre para gestión local|Name for local management
Enviar solicitud|Send request
Agregar contacto local|Add local contact
Liga semanal|Weekly league
Iniciar dúo|Start duo
Finalizar dúo|End duo
Confirmar dúo|Confirm duo
Enviar toque|Send nudge
Publicar progreso de hoy|Publish today's progress
Simular actividad|Simulate activity
Guardar simulación|Save simulation
Simulación local de contacto|Local contact simulation
XP semanal de prueba|Test weekly XP
Marcar pendiente|Mark pending
Marcar activo hoy|Mark active today
Nivel|Level
Casual|Casual
Regular|Regular
Serio|Serious
Obsesivo|Obsessive
Nivel oficial de meta diaria|Official daily goal level
Cómo completar tu meta|How to complete your goal
Palabras escritas|Words written
Estudio activo|Active study
Sprints de escritura / Pomodoro|Writing Sprints / Pomodoro
Duración en minutos|Duration in minutes
▶ Iniciar / Continuar|▶ Start / Resume
Ⅱ Pausar|Ⅱ Pause
Reiniciar|Reset
Solo cuentan las palabras nuevas acreditadas durante el sprint. Bono de hasta 150 XP al completar el tiempo con al menos 25 palabras. Pausar detiene el reloj. Cerrar este panel lo mantiene en la barra superior.|Only newly credited words count during the sprint. Earn up to 150 XP after completing the time with at least 25 words. Pause stops the clock. Closing this panel keeps the timer in the top bar.
⏱ ¡Tiempo cumplido! Toma un descanso|⏱ Time's up! Take a break
Guardar e ir a Zona Relax|Save and go to Relax Zone
Guardar y Continuar escribiendo|Save and keep writing
Guardando…|Saving…
No se pudo guardar. Conservamos tu texto; vuelve a intentarlo.|Could not save. Your text is preserved; please try again.
Zona Relax|Relax Zone
Inhala 4 s · pausa 2 s · exhala 4 s|Breathe in 4 s · hold 2 s · breathe out 4 s
Inhala|Breathe in
Pausa|Hold
Exhala|Breathe out
Descanso cumplido. Vuelve cuando estés listo.|Break complete. Return when you're ready.
Volver a escribir|Back to writing
Hilos de la trama / Promesas|Plot Threads / Promises
Hilos de la trama|Plot threads
Herramientas de autor|Writer tools
Misterio, pista o subtrama|Mystery, clue or subplot
Estado|Status
🟢 Abierto|🟢 Open
🟡 En desarrollo|🟡 Developing
🔵 Resuelto|🔵 Resolved
Agregar hilo|Add thread
Ir al capítulo|Go to chapter
Registra una promesa narrativa y decide cuándo resolverla.|Track a narrative promise and decide when to resolve it.
Nombres y mundos|Names & worlds
Inspiración|Inspiration
Banco de nombres y mundos · Offline|Name & World Bank · Offline
Ambientación|Setting
Victoriano / Gótico|Victorian / Gothic
Fantasía|Fantasy
Ciencia ficción|Science fiction
Realista / Actual|Realistic / Modern
Clásico|Classic
Personaje|Character
Apellido|Surname
Ciudad / Lugar|City / Place
Generar otro nombre|Generate another name
Crear ficha en la Wiki|Create Wiki entry
Combinaciones locales para inspirarte. Revisa coincidencias con nombres reales.|Offline combinations for inspiration. Check for matches with real names.
Compartir Proyecto / Colaborar|Share Project / Collaborate
Envía una copia .strata comprimida con capítulos, Wiki y capas. Tu amigo puede abrirla sin nube y devolverla con sus notas. El original permanece independiente.|Send a compressed .strata copy with chapters, Wiki and layers. Your friend can open it offline and return it with notes. The original remains independent.
El paquete compartido no lleva contraseña. Contiene el manuscrito completo: elige con quién compartirlo.|The shared package has no password. It contains the full manuscript: choose who to share it with.
Exportar copia para lector beta|Export beta reader copy
Abrir copia recibida|Open received copy
Compartir por código · PRO · Próximamente. Requiere configurar acceso privado y límites en el servidor.|Share by code · PRO · Coming soon. Private server access and limits must be configured first.
Capa de Invitado / Lector Beta|Guest / Beta Reader Layer
Nota de lector beta|Beta reader note
Nota del lector|Reader's note
Proteger con contraseña · PRO|Protect with password · PRO
Quitar protección del proyecto|Remove project protection
Retos semanales y medallas|Weekly challenges & medals
Reto semanal · palabras|Weekly challenge · words
Guardar reto|Save challenge
Duelos y liga con amigos|Duels & friends league
☀ Madrugador|☀ Early Bird
✦ Maratón 2k|✦ 2k Marathon
🔥 7 Días Imparable|🔥 7 Days Unstoppable
📚 Investigador APA|📚 APA Researcher
Escribe 50 palabras entre las 5 y las 9.|Write 50 words between 5 and 9 a.m.
Escribe 2000 palabras en un día.|Write 2000 words in one day.
Completa la meta 7 días consecutivos.|Complete your goal for 7 consecutive days.
Añade cinco citas con estilo APA.|Add five citations using APA style.
Desbloqueada|Unlocked
Pendiente|Pending
Papelera del proyecto|Project trash
Enviado a Papelera|Moved to trash
La papelera está vacía.|The trash is empty.
Capítulos, fichas, categorías y capas eliminados. Restaurar conserva el contenido y las notas.|Deleted chapters, entries, categories and layers. Restore keeps content and notes.
✏ Renombrar|✏ Rename
⚙ Editar todo|⚙ Edit all
📄 Duplicar|📄 Duplicate
🎨 Cambiar color / ícono|🎨 Change color / icon
🗑 Enviar a Papelera|🗑 Move to trash
Ajustes|Settings
Configuración|Settings
General|General
Apariencia|Appearance
Personalización|Personalization
Cuenta|Account
Perfil|Profile
Mi perfil|My profile
Iniciar sesión|Sign in
Cerrar sesión|Sign out
Crear cuenta|Create account
Registrarse|Sign up
Correo electrónico|Email address
Correo|Email
Email|Email
Contraseña|Password
Confirmar contraseña|Confirm password
Recordarme|Remember me
Mantener sesión iniciada|Keep me signed in
Continuar con Google|Continue with Google
¿Olvidaste tu contraseña?|Forgot your password?
Recuperar contraseña|Reset password
Enviar enlace de recuperación|Send recovery link
Cambiar avatar|Change avatar
Guardar perfil|Save profile
Datos personales|Personal details
Plan Gratuito|Free Plan
Activar Pro|Activate Pro
Licencia Pro|Pro License
Licencia / Plan|License / Plan
Verificar plan|Verify plan
Activar licencia|Activate license
Clave de licencia|License key
Verificando…|Verifying…
Licencia / plan Pro verificado.|License / Pro plan verified.
Copias en la nube|Cloud backups
Subir copia|Upload backup
Crear copia en la nube|Create cloud backup
Restaurar copia|Restore backup
Sincronizar|Sync
Idioma|Language
Tema|Theme
Tema de la hoja|Paper theme
Tema de Inicio|Home theme
Temas|Themes
Oscuro Grafito|Dark Graphite
Estudio Victoriano|Victorian Study
Azul Noche Académico (Oxford)|Academic Midnight Blue (Oxford)
Verde Biblioteca Clásica|Classic Library Green
Alto Contraste Tinta|High Contrast Ink
Grafito|Graphite
Noche|Night
Bosque|Forest
Ámbar|Amber
Marfil|Ivory
Editorial clásico|Classic editorial
Estudio por canales|Channel studio
Focus / Notion|Focus / Notion
Cinta, Wiki, manuscrito y capas|Ribbon, Wiki, manuscript & layers
Proyectos, capítulos y fuentes en columnas|Projects, chapters & sources in columns
Una barra lateral y herramientas contextuales|One sidebar & contextual tools
Personalizar estudio|Customize studio
Altura de cinta|Ribbon height
Compacta|Compact
Completa|Full
Oculta|Hidden
Paneles|Panels
Barra de herramientas|Toolbar
Autoguardado|Autosave
Guardar automáticamente|Save automatically
Copias de seguridad|Backups
Crear copia al guardar manualmente|Create backup on manual save
Actualización rápida|Quick update
Guardar como…|Save as…
Guardar como...|Save as...
Crear copia en…|Create backup in…
Exportar|Export
Exportar PDF|Export PDF
Exportar Word|Export Word
Restablecer|Reset
Restaurar valores predeterminados|Restore defaults
Aplicar|Apply
Márgenes|Margins
Papel|Paper
Columnas|Columns
Horizontal|Landscape
Vertical|Portrait
Superior|Top
Inferior|Bottom
Izquierdo|Left
Derecho|Right
Ancho|Width
Alto|Height
Zoom|Zoom
Pantalla completa|Full screen
Salir de pantalla completa|Exit full screen
Sin guardar|Unsaved
Guardado|Saved
Error|Error
¿Guardar cambios antes de salir?|Save changes before leaving?
¿Guardar cambios antes de continuar?|Save changes before continuing?
Cancelar operación|Cancel operation
Enlace|Link
Insertar imagen|Insert image
Insertar tabla|Insert table
Tabla|Table
Filas|Rows
Salto de página|Page break
Separador de escena|Scene separator
Nota de capa|Layer note
Cita al pie|Footnote
Nueva cita|New citation
Evento|Event
Nuevo evento|New event
Fecha|Date
Fecha / Año|Date / Year
Carril|Lane
Trama|Plot
Vista dividida|Split view
Panel inferior|Bottom panel
Volver al capítulo|Back to chapter
Sin fecha|Undated
Guardar evento|Save event
Eliminar evento|Delete event
Abrir Línea de tiempo|Open Timeline
Leer más|Read more
Acciones|Actions
Documento|Document
Libro|Book
Capas|Layers
Estrella|Star
Pluma|Quill
Narrativo|Narrative
Investigación|Research
Borrador|Draft
Evidencia|Evidence
Activo|Active
Visible|Visible
Oculto|Hidden`;
  const extra=`+ Categoría|+ Category
+ Columna|+ Column
− Columna|− Column
+ Fila|+ Row
− Fila|− Row
+ Enter crea un separador visual|+ Enter creates a visual divider
Abrir proyecto…|Open project…
Acercar|Zoom in
Alejar|Zoom out
Altura de la cinta|Ribbon height
Amplio|Wide
Aplicar Actualización Rápida|Apply Quick Update
Aplicar formato APA|Apply APA formatting
Archivo actual|Current file
Arrastra desde|Drag from
Arrastra texto aquí para guardarlo, o arrastra un recorte a la hoja.|Drag text here to save it, or drag a clipping onto the page.
Atajos|Shortcuts
Atajos de teclado|Keyboard shortcuts
Auto-formato|Auto-format
Auto-formato de escritor|Writer auto-format
Avatar / Imagen|Avatar / Image
Añadir campo|Add field
Añadir página A4|Add A4 page
Barra flotante de formato estilo Word|Word-style floating format toolbar
Base|Base
Blanco de imprenta, mesa clara de alto contraste|Print white, light high contrast desk
Bordes de página|Page borders
Cada tema adapta toda la interfaz, la Pantalla de Inicio, la Pizarra y la morfología de la hoja.|Each theme adapts the interface, Home, boards and paper styling.
Cajón de recortes|Clippings drawer
Cambiar isotipo|Change emblem
Capa Base (Texto Final)|Base Layer (Final Text)
Capas funcionales|Functional layers
Categorías de capas|Layer categories
Cinta completa|Full ribbon
Cinta de herramientas|Tool ribbon
Cita / Pie|Citation / Footnote
Cita en línea (Autor, Año)|Inline citation (Author, Year)
Citar ficha|Cite entry
Citas y biblioteca|Citations & library
Colmena bioluminiscente|Bioluminescent honeycomb
Color de la capa|Layer color
Color distintivo|Distinctive color
Color y textura|Color & texture
Compacta · 44 px|Compact · 44 px
Configurar meta de palabras o minutos|Configure a word or minute goal
Conserva negrita, cursiva y títulos; descarta colores y fuentes ajenas|Keep bold, italic and headings; discard external colors and fonts
Constelación de nodos|Node constellation
Continua|Continuous
Continuar escribiendo|Keep writing
Controles más espaciados|More spacious controls
Copia de seguridad al pulsar Guardar|Backup when pressing Save
Crea un .strata con fecha en la carpeta backups/|Create a dated .strata file in the backups/ folder
Crear Nuevo Proyecto o Elegir Plantilla|Create New Project or Choose Template
Crear copia ahora|Create backup now
Crear copia de seguridad|Create backup
Cuadro destacado|Callout
Cómica / Guion|Comic / Script
Desactivado|Disabled
Descripción, resumen o notas de investigación|Description, summary or research notes
Diccionario personalizado|Personal dictionary
Disposición estructural|Structural layout
Diálogo —|Dialogue —
Dom|Sun
Efecto animado de Inicio|Home animation
Elegir widgets, banner y vista de proyectos|Choose widgets, banner and project view
Elementos editoriales|Editorial elements
Elige una estructura optimizada para Investigación Académica, Informe Estratégico, Estudio Analítico o Ficción Literaria.|Choose a structure optimized for Academic Research, Strategic Reports, Analytical Study or Literary Fiction.
Eliminar capa|Delete layer
En píxeles de pantalla|In screen pixels
Encabezado y pie|Header & footer
Encabezados separados por coma (opcional)|Comma-separated headers (optional)
Enciende tu llama completando la meta de hoy|Light your flame by completing today's goal
Escena|Scene
Espaciado de párrafo|Paragraph spacing
Espacio de trabajo|Workspace
Espacio y Vistas Rápidas|Workspace & Quick Views
Estrecho|Narrow
Estrecho 1,27 cm · Normal 2,54 cm · Amplio 3,8 cm|Narrow 1.27 cm · Normal 2.54 cm · Wide 3.8 cm
Estudio de temas|Theme studio
Exportar texto final|Export final text
Extractor de citas y datos|Citation & data extractor
Filas de datos|Data rows
Foco|Focus
Formato de inserción|Insertion format
Formato del proyecto|Project format
Fuente del texto|Text font
Fusionar con texto final|Merge into final text
Fusionar seleccionados|Merge selected
Gráfico de barras|Bar chart
Guarda en el archivo abierto mientras escribes|Save to the open file while you write
Guardado automático|Automatic saving
Guardar ficha|Save entry
Haz clic en un atajo y presiona la nueva combinación. Esc cancela.|Click a shortcut and press the new key combination. Esc cancels.
Herramientas|Tools
Hoja continua|Continuous page
Hoja en vivo|Live page
Insertar Cita o Nota al Pie|Insert Citation or Footnote
Insertar Tabla de Estudio|Insert Study Table
Insertar cita (Autor, Año)|Insert citation (Author, Year)
Insertar e Investigación|Insert & Research
Insertar referencia|Insert reference
Investigación / Estudio|Research / Study
Jue|Thu
Lector Beta|Beta Reader
Lienzo libre / Tender de ideas|Free canvas / Idea clothesline
Limpiar formato externo al pegar|Clear external formatting on paste
Lista|List
Listas numeradas automáticas|Automatic numbered lists
Los efectos se pausan fuera de Inicio y respetan la preferencia de movimiento reducido del sistema.|Effects pause outside Home and respect the system's reduced motion preference.
Lun|Mon
Luz Editorial|Editorial Light
Manuscrito principal limpio para exportación|Clean main manuscript for export
Mar|Tue
Marca de agua|Watermark
Matriz comparativa|Comparison matrix
Matriz de literatura|Literature matrix
Meta de palabras|Word goal
Mini-barra al seleccionar texto|Mini toolbar on text selection
Mié|Wed
Modo de vista|View mode
Muestra tus proyectos recientes, conteo de palabras y plantillas al iniciar Strata|Show recent projects, word count and templates when Strata starts
Máquina de Escribir / Sepia|Typewriter / Sepia
Nada|Nothing
Narrativo / Creación|Narrative / Creative
Nombre del estudio|Studio name
Nombre del estudio e isotipo|Studio name & emblem
Nombre exacto (se resalta en el texto)|Exact name (highlighted in the text)
Normas y revisión|Standards & review
Nota|Note
Nota al pie [1]|Footnote [1]
Nota al pie numerada [1]|Numbered footnote [1]
Nueva fuente bibliográfica|New bibliographic source
Nuevo proyecto en blanco|New blank project
Número de página|Page number
Ocultar cinta|Hide ribbon
Orientación|Orientation
Panel de capas|Layers panel
Paneles e Inicio|Panels & Home
Pantalla de Inicio|Home screen
Pantalla de Inicio (Proyectos)|Home screen (Projects)
Pantalla de Inicio al abrir|Home screen on startup
Pantalla dividida|Split screen
Pantalla gigante / completa (F11)|Full screen (F11)
Para todo el documento|For the entire document
Partículas de tinta|Ink particles
Personalizado|Custom
Pizarra|Board
Pizarra de tarjetas|Card board
Portada editorial|Editorial cover
Propiedades estructuradas (Fuente, Fecha, Métrica, Rol…)|Structured properties (Source, Date, Metric, Role…)
Página en blanco|Blank page
Página web (.html)|Web page (.html)
Páginas A4|A4 pages
Páginas o localizador específico (opcional)|Pages or specific locator (optional)
Páginas y datos|Pages & data
Párrafo y fondo|Paragraph & background
Quitar marcas de revisión|Clear review marks
Qué hacer cuando un párrafo empieza con guion y espacio|What to do when a paragraph starts with a dash and a space
Raya de diálogo|Dialogue dash
Redondez de los bordes|Corner rounding
Reglas que se aplican mientras escribes. Ctrl+Z deshace cualquier conversión.|Rules applied while you write. Ctrl+Z undoes any conversion.
Restaurar atajos originales|Restore original shortcuts
Restaurar emblema Strata|Restore Strata emblem
Retoma cualquier investigación o manuscrito exactamente donde lo dejaste. Usa el menú|Resume any research or manuscript exactly where you left off. Use the menu
Salir|Exit
Salir del modo Zen (Esc)|Exit Zen mode (Esc)
Sangría APA · 1.27 cm|APA indent · 1.27 cm
Sans-Serif técnica, paneles translúcidos y trazos suaves|Technical sans serif, translucent panels and soft outlines
Selecciona la carpeta del código actualizado. Se conservan tus proyectos y preferencias. Reinicia Strata después de aplicarla.|Select the updated source folder. Projects and preferences are preserved. Restart Strata after applying.
Selecciona texto y pulsa ✂ Recortar al cajón o Ctrl+Shift+X. También puedes arrastrarlo aquí.|Select text and press ✂ Clip selection or Ctrl+Shift+X. You can also drag it here.
Serif clásica, marco doble bronce y florón — ❖ —|Classic serif, double bronze frame and ornament — ❖ —
Serif clásica, verde profundo y papel cálido|Classic serif, deep green and warm paper
Serif editorial, mesa azul y papel marfil|Editorial serif, blue desk and ivory paper
Sin color|No color
Sprint / Pomodoro|Sprint / Pomodoro
Sáb|Sat
Símbolos especiales|Special characters
Tabla · filas × columnas|Table · rows × columns
Tamaño base|Base size
Tamaño de papel|Paper size
También puedes alternarlos desde los interruptores de la barra superior.|You can also toggle them using the switches in the top bar.
Temas, fondo y efectos|Themes, background & effects
Texto de la referencia o nota al pie|Reference or footnote text
Texto final|Final text
Texto nítido, interfaz negra y hoja blanca|Crisp text, black interface and white paper
Texto plano (.txt)|Plain text (.txt)
Tipo de capa|Layer type
Tipografía mecanográfica y papel crema cálido|Typewriter font and warm cream paper
Tipografía por defecto de la hoja. El formato aplicado a una selección siempre tiene prioridad.|Default paper typography. Formatting applied to a selection always takes priority.
Tu identidad, tu disposición y la atmósfera del estudio.|Your identity, your layout and your studio atmosphere.
Una sola fila horizontal|A single horizontal row
Usar capa activa|Use active layer
Usar esta disposición por defecto|Use this layout by default
Vaciar capa|Empty layer
Vie|Fri
Vincular con una Ficha / Fuente de la Wiki (opcional)|Link a Wiki Entry / Source (optional)
Vista y Análisis|View & Analysis
Vistas y sesión|Views & session
Wiki de fichas|Wiki entries
Wiki y Fuentes|Wiki & Sources
al inicio del renglón|at the start of a line
al inicio inicia una lista numerada|at the start creates a numbered list
hacia un párrafo para anclar una nota al margen.|onto a paragraph to anchor a margin note.
palabras|words
páginas|pages
para fijar, duplicar o renombrar.|to pin, duplicate or rename.
se convierte en|becomes
— Escribir referencia manual —|— Write reference manually —
⚙ Configurar meta|⚙ Configure goal
🎨 Personalización|🎨 Personalization
Tu espacio en Strata|Your space in Strata
Un lugar para escribir, investigar y dar forma a tus ideas.|A place to write, research and shape your ideas.
Comprobando el servicio de cuentas…|Checking account service…
Repite la contraseña|Repeat password
Mostrar|Show
Ocultar|Hide
Mostrar u ocultar contraseña|Show or hide password
Usa al menos 10 caracteres.|Use at least 10 characters.
Entrar a Strata|Sign in to Strata
Crear mi cuenta|Create my account
Continuar en modo invitado|Continue as guest
Cuenta conectada · Acceso en la nube|Connected account · Cloud access
Cuenta local · Este equipo|Local account · This device
Tus documentos siguen en tu equipo. Puedes guardar copias privadas en la nube desde tu perfil.|Your documents stay on your device. You can save private cloud backups from your profile.
Tu cuenta puede usarse en otros equipos. Las copias en la nube aún no están habilitadas.|Your account works on other devices. Cloud backups are not enabled yet.
Puedes crear una cuenta local o escribir como invitado. Tus documentos se guardan en este equipo.|Create a local account or write as a guest. Documents are saved on this device.
El servicio de cuentas no está disponible. Puedes continuar como invitado.|Account service is unavailable. You can continue as a guest.
Escribe primero el correo de tu cuenta.|Enter your account email first.
Introduce un correo electrónico válido.|Enter a valid email address.
La contraseña debe tener al menos 10 caracteres.|Your password must contain at least 10 characters.
Introduce tu contraseña.|Enter your password.
Escribe tu nombre.|Enter your name.
Las contraseñas no coinciden.|Passwords do not match.
Creando tu cuenta…|Creating your account…
Iniciando sesión…|Signing in…
Confirma tu correo y luego inicia sesión.|Confirm your email, then sign in.
No se pudo conectar. Tu trabajo local sigue disponible.|Could not connect. Your local work remains available.
No se pudo solicitar la recuperación. Intenta de nuevo.|Could not request recovery. Try again.
Abriendo el navegador para continuar…|Opening your browser to continue…
El acceso venció. Puedes intentarlo de nuevo.|Sign-in expired. You can try again.
Esperando la conexión con el servicio…|Waiting for a connection to the service…
No se pudo abrir el acceso con Google.|Could not start Google sign-in.
Perfil de usuario|User profile
Cambiar foto de perfil|Change profile photo
Invitado|Guest
Modo invitado|Guest mode
Documentos guardados en este equipo|Documents saved on this device
Plan sin verificar|Unverified plan
Cuenta conectada al servicio de Strata.|Account connected to Strata's service.
Cuenta y documentos locales en este equipo.|Account and documents stored locally on this device.
Copias privadas en la nube|Private cloud backups
Las copias en la nube no están conectadas en esta instalación. Tu trabajo permanece en el disco.|Cloud backups are not connected in this installation. Your work remains on disk.
Editar perfil|Edit profile
Activar licencia Pro|Activate Pro license
Cambiar cuenta|Switch account
Actualizando cuenta…|Refreshing account…
No se pudo actualizar la cuenta.|Could not refresh account.
Sin conexión. Se muestran los últimos datos disponibles.|Offline. Showing the latest available data.
Subir copia del proyecto actual|Upload current project backup
Subiendo una copia privada…|Uploading a private backup…
Muestra u oculta esta herramienta del espacio de escritura.|Show or hide this tool in the writing workspace.
Recorre el historial de edición.|Navigate the editing history.
Cambios pendientes|Unsaved changes
Herramienta|Tool
No se encontró el archivo del proyecto.|The project file was not found.
Esta función necesita una licencia Strata Pro verificada.|This feature requires a verified Strata Pro license.
Contraseña incorrecta o archivo protegido alterado.|Incorrect password or modified protected file.
Proyecto cifrado. Las nuevas copias también estarán protegidas.|Project encrypted. New backups will be protected too.
Protección quitada.|Protection removed.
No se pudo proteger el proyecto.|Could not protect the project.
Reto guardado.|Challenge saved.
Copia para lector beta. Usa «Nota de lector beta» en Capas y Estructura.|Beta reader copy. Use “Beta reader note” in Layers & Structure.
Bienvenido de nuevo. Una página a la vez.|Welcome back. One page at a time.
Funciones Strata Pro|Strata Pro features
Disponible|Available
En preparación|In preparation
Cifrado con contraseña|Password encryption
Sincronización en la nube|Cloud synchronization
Compartir por código|Share by code
Compilador EPUB / Dossier|EPUB / Dossier compiler
Temas Pro|Pro themes
Abrir|Open
Escribe una duración positiva en minutos.|Enter a positive duration in minutes.
Duelos de escritura|Writing duels
Seguimiento personal de XP semanal. No envía invitaciones ni mensajes. Para competir con datos reales, conecta Supabase en Amigos y Ligas.|Personal weekly XP tracking. No invitations or messages are sent. To compete using real data, connect Supabase in Friends & Leagues.
Actualizar competidores|Refresh competitors
Competidor|Competitor
Meta del duelo · XP|Duel goal · XP
Iniciar seguimiento del duelo|Start tracking duel
Liga sincronizada con Supabase.|League synced with Supabase.
Simulación local: las puntuaciones no son una competencia en línea.|Local simulation: scores are not an online competition.
Semana finalizada|Week ended
Ambos completaron|Both completed
Meta personal cumplida|Personal goal completed
Rival completó su meta|Rival completed their goal
En curso|In progress
Importar documento|Import document
¿Cómo quieres abrir este documento?|How do you want to open this document?
Todo en una sola hoja (Recomendado)|Everything in a single sheet (Recommended)
Conserva todos los títulos, subtítulos y párrafos juntos en una única hoja continua, igual que en Word.|Keeps all titles, subtitles, and paragraphs together in one continuous sheet, just like Word.
Separar en hojas por títulos principales / capítulos|Split into sheets by main headings / chapters
Separar también por subtítulos (Título 1 y Título 2)|Split by subtitles too (Heading 1 & Heading 2)
Título del proyecto|Project title`;
  const dialogs=`Abrir como proyecto nuevo|Open as new project
Abrir creador de temas · colores, wallpaper y cristal|Open theme creator · colors, wallpaper & glass
Acceso|Access
Actualizar lista|Refresh list
Agrupar carriles por|Group lanes by
Ajustar al contenido|Fit to content
Altura|Height
Antes (pt)|Before (pt)
Aplicar a este proyecto|Apply to this project
Aplicar texto|Apply text
Aplicar y conservar en este proyecto|Apply and keep in this project
Auditor de claridad y rigor|Clarity & Research Auditor
Autoguardado ON|Autosave ON
Autor / autores|Author / authors
Añadir evento|Add event
Añadir relación|Add relationship
Biblioteca de citas guardadas|Saved citation library
Buscar siguiente|Find next
Cambiar banner superior|Change top banner
Capa|Layer
Capítulo de origen|Source chapter
Capítulo vinculado|Linked chapter
Carriles|Lanes
Categoría visual|Visual category
Categorías de la Wiki|Wiki categories
Cerrar pantalla dividida|Close split screen
Citar en hoja|Cite on page
Clave de producto STRATA-PRO-…|STRATA-PRO-… product key
Color de categoría|Category color
Color de hoja|Paper color
Comparar|Compare
Comparar con|Compare with
Comparar versiones|Compare versions
Comprobar mi plan en Supabase|Check my plan in Supabase
Conectar ↗|Connect ↗
Configurar nivel oficial de meta|Configure official goal level
Contenido|Content
Continuar con correo|Continue with email
Creador de temas y espacio de trabajo|Theme & Workspace Creator
Crear flecha|Create arrow
Crear o editar|Create or edit
Después (pt)|After (pt)
Detalles|Details
Disposición de la hoja|Page layout
Disposición en vivo|Live layout
Duplicar ficha|Duplicate entry
Editorial / revista|Publisher / journal
Elegir imagen de fondo|Choose background image
Eliminar selección|Delete selection
Encabezado|Header
Encabezado y pie de página|Header & footer
Enfoque|Focus
Espaciado del párrafo|Paragraph spacing
Etiqueta|Label
Etiquetar conexión|Label connection
Exportar .bib|Export .bib
Exportar .json|Export .json
Extracto o evidencia|Excerpt or evidence
Fecha / Época / Etapa|Date / Era / Stage
Formato|Format
Fuentes bibliográficas · APA / BibTeX|Bibliographic sources · APA / BibTeX
Guardar categoría|Save category
Guardar como|Save as
Guardar como mi tema personalizado|Save as my custom theme
Guardar en la Wiki|Save to Wiki
Guardar extracto en la ficha|Save excerpt to entry
Guardar instantánea|Save snapshot
Guardar nivel|Save level
Guardar referencia|Save reference
Guardar tipo de papel|Save paper type
Guardar un tipo de papel|Save a paper type
Hallazgos|Findings
Imagen de portada…|Cover image…
Importador rápido · referencia en texto crudo|Quick importer · raw reference text
Importar .bib / .json|Import .bib / .json
Importar tema .json|Import theme .json
Insertar cita|Insert citation
Insertar cita · APA 7|Insert citation · APA 7
Insertar portada|Insert cover
Interpretar referencia|Parse reference
Leer al lado|Read alongside
Lienzo|Canvas
Mayúsculas y minúsculas|Match case
Mi cuenta|My account
Modo funcional|Functional mode
Nombre de la ficha|Entry name
Nombre de la instantánea|Snapshot name
Nombre del papel|Paper name
Nombre del tema|Theme name
Notas de la ficha|Entry notes
Palabra|Word
Paneles laterales|Side panels
Personalizar / intercambiar paneles|Customize / swap panels
Personalizar pantalla de Inicio|Customize Home screen
Pie|Footer
Postura / tesis|Position / thesis
Presentación de la ficha|Entry presentation
Proyectos recientes|Recent projects
Página o rango de páginas|Page or page range
Quitar|Remove
Quitar banner|Remove banner
Quitar imagen de fondo|Remove background image
Rangos de autor · metas personales|Writer ranks · personal goals
Redondez (0 a 16 px)|Corner rounding (0 to 16 px)
Reemplazar por|Replace with
Reemplazar siguiente|Replace next
Reemplazar todos|Replace all
Reemplazar…|Replace…
Relacionar con|Relate to
Relación|Relationship
Restaurar colores del tema base|Restore base theme colors
Restaurar tema|Restore theme
Sangría de primera línea (cm)|First line indent (cm)
Subtítulo|Subtitle
Texto citado (opcional para paráfrasis)|Quoted text (optional for paraphrases)
Texto personalizado|Custom text
Texto seleccionado / extracto|Selected text / excerpt
Textura|Texture
Tiempo|Time
Tipo de relación|Relationship type
Todo|All
Todos|All
Trama / carril|Plot / lane
Usar el papel del tema|Use theme paper
Vaciar contenido|Clear content
Validar clave y activar Pro|Validate key & activate Pro
Ver capítulo|View chapter
Vista dividida / Panel inferior|Split view / Bottom panel
Volver a analizar|Analyze again
◇ Lienzo libre|◇ Free canvas
⛶ Expandir a pantalla completa|⛶ Expand to full screen
＋ Evento|＋ Event
＋ Lienzo|＋ Canvas`;
  const en=Object.fromEntries((pairs+'\n'+extra+'\n'+dialogs).split('\n').filter(Boolean).map(line=>{const at=line.indexOf('|');return[line.slice(0,at),line.slice(at+1)];}));
  const es=Object.fromEntries(Object.keys(en).map(k=>[k,k])),seen=new WeakMap(),attributes=new WeakMap();let language='es',ready=false,pending=false;
  const excluded='[data-user-text],script,style,textarea,[contenteditable=true],.page-editor,.parallel-editor,.fr-name,.fr-desc,.fr-props,.ficha-name,.ficha-title,.rc-title,.rc-excerpt,.rc-preview-line,.nav-heading strong,.channel-row>.channel-link,#ficha-cats button[data-category]:not([data-category=ALL]),.v12-name,.user-name,.profile-name,.profile-heading strong';
  function t(text){if(language==='es')return text;const trimmed=text.trim();if(en[trimmed])return text.replace(trimmed,en[trimmed]);const label=value=>{const key=Object.keys(en).find(k=>k.toLocaleLowerCase('es')===value.toLocaleLowerCase('es'));return key?en[key]:value;};let m;
    if((m=trimmed.match(/^Abre (.+) para aplicarlo al documento o al texto seleccionado\.$/)))return 'Open '+label(m[1])+' to apply it to the document or selected text.';
    if((m=trimmed.match(/^Aplica (.+) al texto o a la vista actual\.$/)))return 'Apply '+label(m[1])+' to the text or current view.';
    if((m=trimmed.match(/^Abre (.+) y elige la opción que quieres aplicar\.$/)))return 'Open '+label(m[1])+' and choose an option.';
    return text.replace(/(\d+) palabras en este sprint\./g,'$1 words in this sprint.').replace(/(\d+) palabras/g,'$1 words').replace(/(\d+) min en sesión/g,'$1 min in session').replace(/(\d+) páginas/g,'$1 pages').replace(/protectores · gana uno cada 3 días seguidos/g,'streak freezes · earn one every 3 consecutive days').replace(/(\d+) días/g,'$1 days').replace(/\b1 notas?\b/g,'1 note').replace(/(\d+) notas?\b/g,'$1 notes').replace(/\b1 words\b/g,'1 word').replace(/\b1 pages\b/g,'1 page').replace(/(\d+)% de la meta de hoy/g,"$1% of today's goal").replace(/(\d+)% del reto semanal/g,'$1% of weekly challenge').replace(/XP esta semana/g,'XP this week').replace(/Bronce ·/g,'Bronze ·').replace(/Récord diario:/g,'Daily record:').replace(/sprints completados/g,'completed sprints').replace(/Guardado en /g,'Saved to ').replace(/Guardado \+ copia en backups\/ /g,'Saved + backup in backups/ ').replace(/Página (\d+) de (\d+)/g,'Page $1 of $2').replace(/(\d+) de (\d+) resultados/g,'$1 of $2 matches').replace(/0 resultados/g,'0 matches').replace(/protectores · gana uno cada 3 días seguidos/g,'streak freezes · earn one every 3 consecutive days');
  }
  function translate(root=document.body){if(!root)return;const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;while((n=walker.nextNode())){if(n.parentElement?.closest(excluded))continue;const old=seen.get(n),source=old&&n.nodeValue===old.last?old.source:n.nodeValue,next=t(source);seen.set(n,{source,last:next});if(n.nodeValue!==next)n.nodeValue=next;}
    root.querySelectorAll('[title],[placeholder],[aria-label]').forEach(node=>{if(node.closest('[contenteditable=true],.page-editor,.recent-card,.ficha-row'))return;const cache=attributes.get(node)||{};for(const attr of ['title','placeholder','aria-label']){if(!node.hasAttribute(attr))continue;const value=node.getAttribute(attr),old=cache[attr],source=old&&old.last===value?old.source:value,next=t(source);cache[attr]={source,last:next};if(next!==value)node.setAttribute(attr,next);}attributes.set(node,cache);});
    document.querySelectorAll('.page-editor,#parallel-editor').forEach(n=>{if(n.lang!==language)n.lang=language;});
  }
  function selector(){const select=document.createElement('select');select.className='language-switch';select.setAttribute('aria-label','Idioma');select.innerHTML='<option value="es">🌐 ES</option><option value="en">🌐 EN</option>';select.value=language;select.onchange=()=>setLanguage(select.value);return select;}
  const dirtyRoots=new Set();let dialogCheckNeeded=false;
  const isEditableNode=node=>{const el=node?.nodeType===1?node:node?.parentElement;return Boolean(el&&el.closest('.page-editor,#parallel-editor,[contenteditable="true"],textarea,input'));};
  function schedule(records){
    if(Array.isArray(records)){
      let relevant=false;
      for(const r of records){
        if(isEditableNode(r.target))continue;
        if(r.type==='childList'){
          for(const added of r.addedNodes){if(added.nodeType===1&&!isEditableNode(added)){dirtyRoots.add(added);relevant=true;if(added.matches?.('#strata-login,#profile-dialog')||added.querySelector?.('#strata-login,#profile-dialog'))dialogCheckNeeded=true;}}
        }else if(r.type==='attributes'&&r.target?.nodeType===1){
          dirtyRoots.add(r.target);relevant=true;
        }
      }
      if(!relevant)return;
    }else{
      dirtyRoots.add(document.body);dialogCheckNeeded=true;
    }
    if(pending)return;pending=true;
    requestAnimationFrame(()=>{
      pending=false;
      if(dialogCheckNeeded){dialogCheckNeeded=false;for(const host of document.querySelectorAll('#strata-login .v8-dialog-body,#profile-dialog .v8-dialog-body'))if(!host.querySelector('.language-switch'))host.prepend(selector());}
      if(language!=='es'){const roots=[...dirtyRoots];dirtyRoots.clear();if(roots.includes(document.body)){translate(document.body);}else{for(const root of roots)if(root.isConnected)translate(root);}}else{dirtyRoots.clear();}
    });
  }
  async function setLanguage(value){language=value==='en'?'en':'es';state.config.language=language;document.documentElement.lang=language;document.querySelectorAll('.language-switch').forEach(n=>n.value=language);if(!ready)return;translate();document.dispatchEvent(new CustomEvent('strata:language',{detail:{language}}));scheduleConfigSave();try{await apiPost('/api/language',{language});}catch(e){console.warn('Spellcheck language',e);}}
  function init(){if(ready)return;ready=true;language=state.config.language==='en'?'en':'es';document.querySelector('.tb-right').prepend(selector());const observer=new MutationObserver(schedule);observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['title','placeholder','aria-label']});setLanguage(language);}
  function register(entries){Object.assign(en,entries);for(const key of Object.keys(entries))es[key]=key;}
  return{init,t,setLanguage,translate,selector,register,dictionaries:{es,en},get language(){return language;}};
})();
const ICONS = {
  moon: `<svg viewBox="0 0 24 24"><path d="M20.2 13.4A8.2 8.2 0 0 1 10.6 3.8a8.5 8.5 0 1 0 9.6 9.6Z"/></svg>`,
  clock: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v4.8l3.2 1.9"/></svg>`,
  zap: `<svg viewBox="0 0 24 24"><path d="M13 2.5L4.5 14h6.5l-1 7.5L19.5 10H13V2.5Z"/></svg>`,
  pen: `<svg viewBox="0 0 24 24"><path d="M16.2 3.8a2.1 2.1 0 0 1 3 3L7.5 18.5 3.5 19.5l1-4L16.2 3.8Z"/><path d="M13.5 6.5l4 4"/></svg>`,
  fullscreen: `<svg viewBox="0 0 24 24"><path d="M8 3.5H4.5a1 1 0 0 0-1 1V8M16 3.5h3.5a1 1 0 0 1 1 1V8M3.5 16v3.5a1 1 0 0 0 1 1H8M20.5 16v3.5a1 1 0 0 1-1 1H16"/></svg>`,
  canvas: `<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="m7.5 16.5 2.8-.8 6.4-6.4-2-2-6.4 6.4-.8 2.8Z"/></svg>`,
  network: `<svg viewBox="0 0 24 24"><circle cx="5.5" cy="6" r="2.5"/><circle cx="18.5" cy="6" r="2.5"/><circle cx="12" cy="18.5" r="2.5"/><path d="M8 6h8M6.8 8.3l3.9 7.8M17.2 8.3l-3.9 7.8"/></svg>`,
  timeline: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h18M5 6v2.5M12 15.5V18M19 6v2.5"/><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>`,
  undo: `<svg viewBox="0 0 24 24"><path d="M4.5 8h10a5.5 5.5 0 0 1 0 11H11"/><path d="M8.5 4L4.5 8l4 4"/></svg>`,
  redo: `<svg viewBox="0 0 24 24"><path d="M19.5 8h-10a5.5 5.5 0 0 0 0 11H13"/><path d="M15.5 4l4 4-4 4"/></svg>`,
  layers: `<svg viewBox="0 0 24 24"><path d="M12 3.5L3 8l9 4.5L21 8l-9-4.5Z"/><path d="M3 12.5L12 17l9-4.5"/><path d="M3 16.5L12 21l9-4.5"/></svg>`,
  filePlus: `<svg viewBox="0 0 24 24"><path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8L14 2.5Z"/><path d="M14 2.5V8h5.5"/><path d="M12 18v-5.5"/><path d="M9.25 15.25h5.5"/></svg>`,
  folderOpen: `<svg viewBox="0 0 24 24"><path d="M20.5 18.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h4.2l2 2.5h6.8a2 2 0 0 1 2 2v8.5Z"/></svg>`,
  save: `<svg viewBox="0 0 24 24"><path d="M18.5 20.5h-13a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h10l5 5v10a2 2 0 0 1-2 2Z"/><path d="M16.5 20.5v-6.5h-9v6.5"/><path d="M7.5 3.5v4.5h7"/></svg>`,
  archive: `<svg viewBox="0 0 24 24"><path d="M20.5 8.5v10a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-10"/><rect x="2.5" y="3.5" width="19" height="5" rx="1.2"/><path d="M10 12.5h4"/></svg>`,
  printer: `<svg viewBox="0 0 24 24"><path d="M7 9V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v5"/><path d="M6.5 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1.5"/><rect x="6.5" y="14.5" width="11" height="6.5" rx="1"/></svg>`,
  fileText: `<svg viewBox="0 0 24 24"><path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8L14 2.5Z"/><path d="M14 2.5V8h5.5"/><path d="M8.5 13h7"/><path d="M8.5 17h7"/><path d="M8.5 9h2.5"/></svg>`,
  x: `<svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>`,
  settings: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  book: `<svg viewBox="0 0 24 24"><path d="M4.5 19.2A2.3 2.3 0 0 1 6.8 17H19.5"/><path d="M6.8 3.5H19.5v17H6.8a2.3 2.3 0 0 1-2.3-2.3V5.8a2.3 2.3 0 0 1 2.3-2.3Z"/></svg>`,
  inbox: `<svg viewBox="0 0 24 24"><path d="M21 12.5h-5.5l-1.8 2.8h-3.4l-1.8-2.8H3"/><path d="M5.7 5.2L3 12.5v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6l-2.7-7.3A2 2 0 0 0 16.4 4H7.6a2 2 0 0 0-1.9 1.2Z"/></svg>`,
  toolbar: `<svg viewBox="0 0 24 24"><rect x="3.5" y="4" width="17" height="16" rx="2.5"/><path d="M3.5 10h17"/></svg>`,
  focus: `<svg viewBox="0 0 24 24"><path d="M8.5 3.5H5.5a2 2 0 0 0-2 2v3m17 0v-3a2 2 0 0 0-2-2h-3m0 17h3a2 2 0 0 0 2-2v-3m-17 0v3a2 2 0 0 0 2 2h3"/><circle cx="12" cy="12" r="2.2"/></svg>`,
  minimize: `<svg viewBox="0 0 24 24"><path d="M5.5 12h13"/></svg>`,
  maximize: `<svg viewBox="0 0 24 24"><rect x="4.5" y="4.5" width="15" height="15" rx="2"/></svg>`,
  restore: `<svg viewBox="0 0 24 24"><rect x="4.5" y="7.5" width="11.5" height="11.5" rx="1.8"/><path d="M8.5 7.5V5.8A1.3 1.3 0 0 1 9.8 4.5h8.4a1.3 1.3 0 0 1 1.3 1.3v8.4a1.3 1.3 0 0 1-1.3 1.3H16"/></svg>`,
  clipboard: `<svg viewBox="0 0 24 24"><path d="M16 4.5h2a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2h2"/><rect x="8" y="2.5" width="8" height="4" rx="1.2"/></svg>`,
  scissors: `<svg viewBox="0 0 24 24"><circle cx="6.5" cy="6.5" r="2.8"/><circle cx="6.5" cy="17.5" r="2.8"/><path d="M19.5 4.5L8.6 15.4M14.5 14.5l5 5M8.6 8.6L12 12"/></svg>`,
  copy: `<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11.5" height="11.5" rx="2"/><path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5"/></svg>`,
  clipboardType: `<svg viewBox="0 0 24 24"><path d="M16 4.5h2a2 2 0 0 1 2 2V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2h2"/><rect x="8" y="2.5" width="8" height="4" rx="1.2"/><path d="M9 12.5V11h6v1.5M12 11v6"/></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>`,
  chevronUp: `<svg viewBox="0 0 24 24"><path d="M18 15l-6-6-6 6"/></svg>`,
  aUp: `<svg viewBox="0 0 24 24"><path d="M3.5 18.5L8 7l4.5 11.5M5 15h6"/><path d="M15.5 10L18 7.5 20.5 10M18 7.5v8"/></svg>`,
  aDown: `<svg viewBox="0 0 24 24"><path d="M3.5 18.5L8 7l4.5 11.5M5 15h6"/><path d="M15.5 13L18 15.5 20.5 13M18 7.5v8"/></svg>`,
  eraser: `<svg viewBox="0 0 24 24"><path d="M20 20H7.5L3.2 15.7a2 2 0 0 1 0-2.8l9.9-9.9a2 2 0 0 1 2.8 0l4.9 4.9a2 2 0 0 1 0 2.8L11.5 20"/></svg>`,
  bold: `<svg viewBox="0 0 24 24"><path d="M6.5 4.5h7a3.8 3.8 0 0 1 0 7.5h-7V4.5Z"/><path d="M6.5 12h8a3.8 3.8 0 0 1 0 7.5h-8V12Z"/></svg>`,
  italic: `<svg viewBox="0 0 24 24"><path d="M18.5 4.5h-8M13.5 19.5h-8M14.5 4.5l-5 15"/></svg>`,
  underline: `<svg viewBox="0 0 24 24"><path d="M6.5 4v6.5a5.5 5.5 0 0 0 11 0V4"/><path d="M4.5 20.5h15"/></svg>`,
  strike: `<svg viewBox="0 0 24 24"><path d="M16 4.5H9.5a3 3 0 0 0-2.8 4"/><path d="M14 12a3.8 3.8 0 0 1 0 7.5H6.5"/><path d="M4 12h16"/></svg>`,
  superscript: `<svg viewBox="0 0 24 24"><path d="m4 7 8 8M12 7l-8 8"/><path d="M20 11h-4c0-1.5.4-2 1.5-2.5S20 7.3 20 6a1.9 1.9 0 0 0-3.5-1"/></svg>`,
  subscript: `<svg viewBox="0 0 24 24"><path d="m4 5 8 8M12 5l-8 8"/><path d="M20 19h-4c0-1.5.4-2 1.5-2.5S20 15.3 20 14a1.9 1.9 0 0 0-3.5-1"/></svg>`,
  baseline: `<svg viewBox="0 0 24 24"><path d="M4.5 20h15M6.5 16L12 4.5 17.5 16M8.5 12h7"/></svg>`,
  highlighter: `<svg viewBox="0 0 24 24"><path d="m9 11.5-5.5 5.5v3h8.5l3-3"/><path d="m21.2 11.8-4.4 4.4a2 2 0 0 1-2.8 0l-4.8-4.8a2 2 0 0 1 0-2.8l4.4-4.4"/></svg>`,
  list: `<svg viewBox="0 0 24 24"><path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12"/><circle cx="4" cy="6.5" r=".9" fill="currentColor"/><circle cx="4" cy="12" r=".9" fill="currentColor"/><circle cx="4" cy="17.5" r=".9" fill="currentColor"/></svg>`,
  listOrdered: `<svg viewBox="0 0 24 24"><path d="M10 6.5h10.5M10 12h10.5M10 17.5h10.5"/><path d="M4 6h1.2v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/></svg>`,
  outdent: `<svg viewBox="0 0 24 24"><path d="M7 8.5L3.5 12 7 15.5"/><path d="M20.5 12H10.5M20.5 6.5H10.5M20.5 17.5H10.5"/></svg>`,
  indent: `<svg viewBox="0 0 24 24"><path d="M3.5 8.5L7 12l-3.5 3.5"/><path d="M20.5 12H10.5M20.5 6.5H10.5M20.5 17.5H10.5"/></svg>`,
  alignLeft: `<svg viewBox="0 0 24 24"><path d="M16.5 10H3.5M20.5 6H3.5M20.5 14H3.5M16.5 18H3.5"/></svg>`,
  alignCenter: `<svg viewBox="0 0 24 24"><path d="M18 10H6M20.5 6H3.5M20.5 14H3.5M18 18H6"/></svg>`,
  alignRight: `<svg viewBox="0 0 24 24"><path d="M20.5 10H7.5M20.5 6H3.5M20.5 14H3.5M20.5 18H7.5"/></svg>`,
  alignJustify: `<svg viewBox="0 0 24 24"><path d="M20.5 10H3.5M20.5 6H3.5M20.5 14H3.5M20.5 18H3.5"/></svg>`,
  quote: `<svg viewBox="0 0 24 24"><path d="M4 20c3 0 6.5-1.2 6.5-7.5V5.5a1.5 1.5 0 0 0-1.5-1.5H5a1.5 1.5 0 0 0-1.5 1.5V11A1.5 1.5 0 0 0 5 12.5h1.5c0 2-.5 3.5-2.5 3.5v4Z"/><path d="M14.5 20c3 0 6.5-1.2 6.5-7.5V5.5A1.5 1.5 0 0 0 19.5 4h-4A1.5 1.5 0 0 0 14 5.5V11a1.5 1.5 0 0 0 1.5 1.5H17c0 2-.5 3.5-2.5 3.5v4Z"/></svg>`,
  image: `<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><circle cx="8.8" cy="8.8" r="1.4"/><path d="M20.5 15.5l-4.8-4.8L5.5 20.5"/></svg>`,
  divider: `<svg viewBox="0 0 24 24"><path d="M3 12h5.5M15.5 12H21"/><path d="M12 9l3 3-3 3-3-3 3-3Z"/></svg>`,
  pageBreak: `<svg viewBox="0 0 24 24"><path d="M14 2.5H6.5a2 2 0 0 0-2 2v5h15V8L14 2.5Z"/><path d="M4.5 14.5v5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-5h-15Z"/><path d="M2.5 12h19" stroke-dasharray="3 3"/></svg>`,
  messagePlus: `<svg viewBox="0 0 24 24"><path d="M20.5 14.5a2 2 0 0 1-2 2H8l-4.5 4V5.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v9Z"/><path d="M12 7.5v5.5M9.25 10.25h5.5"/></svg>`,
  minus: `<svg viewBox="0 0 24 24"><path d="M5.5 12h13"/></svg>`,
  plus: `<svg viewBox="0 0 24 24"><path d="M12 5.5v13M5.5 12h13"/></svg>`,
  scroll: `<svg viewBox="0 0 24 24"><path d="M8.5 20.5H19a2 2 0 0 0 2-2v-1.8H10.5v1.8a2 2 0 1 1-4 0V5.5a2 2 0 1 0-4 0v2.8h4"/><path d="M19 16.7V5.5a2 2 0 0 0-2-2H4.5"/></svg>`,
  search: `<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7.5"/><path d="M20.5 20.5l-4.2-4.2"/></svg>`,
  grip: `<svg viewBox="0 0 24 24"><circle cx="9.2" cy="5.5" r="1.1" fill="currentColor"/><circle cx="9.2" cy="12" r="1.1" fill="currentColor"/><circle cx="9.2" cy="18.5" r="1.1" fill="currentColor"/><circle cx="14.8" cy="5.5" r="1.1" fill="currentColor"/><circle cx="14.8" cy="12" r="1.1" fill="currentColor"/><circle cx="14.8" cy="18.5" r="1.1" fill="currentColor"/></svg>`,
  trash: `<svg viewBox="0 0 24 24"><path d="M3.5 6.5h17"/><path d="M18.5 6.5v12a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-12m3.5 0V4.8A1.3 1.3 0 0 1 10.3 3.5h3.4A1.3 1.3 0 0 1 15 4.8v1.7"/></svg>`,
  palette: `<svg viewBox="0 0 24 24"><circle cx="13.5" cy="7" r=".8" fill="currentColor"/><circle cx="17" cy="10.8" r=".8" fill="currentColor"/><circle cx="8.8" cy="7.8" r=".8" fill="currentColor"/><circle cx="7" cy="12.5" r=".8" fill="currentColor"/><path d="M12 2.5A9.5 9.5 0 0 0 2.5 12c0 5.2 4.3 9.5 9.5 9.5.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1.1a1.6 1.6 0 0 1 1.6-1.6h1.9c2.9 0 5.2-2.3 5.2-5.2 0-4.9-4.3-8.4-9.5-8.4Z"/></svg>`,
  type: `<svg viewBox="0 0 24 24"><path d="M5 6.5V4.5h14v2M9 19.5h6M12 4.5v15"/></svg>`,
  wand: `<svg viewBox="0 0 24 24"><path d="M15 4.2V2.5M15 15.5v-1.7M8.5 9h1.7M19.8 9h1.7M17.8 11.8l1.2 1.2M17.8 6.2L19 5M12.2 6.2L11 5M3.5 20.5l9-9"/></svg>`,
  panels: `<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M9.2 3.5v17M14.8 3.5v17"/></svg>`,
  keyboard: `<svg viewBox="0 0 24 24"><rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="M6.5 8.5h.5M10.2 8.5h.5M13.8 8.5h.5M17.5 8.5h.5M8 12h.5M12 12h.5M16 12h.5M7.5 15.5h9"/></svg>`,
  eyeOpen: `<svg viewBox="0 0 24 24"><path d="M2 12s3.8-7.2 10-7.2S22 12 22 12s-3.8 7.2-10 7.2S2 12 2 12Z"/><circle cx="12" cy="12" r="2.8"/></svg>`,
  eyeOff: `<svg viewBox="0 0 24 24"><path d="M17.8 17.8A9.8 9.8 0 0 1 12 19.2C5.8 19.2 2 12 2 12a17.6 17.6 0 0 1 4.9-5.7M9.9 5A9.3 9.3 0 0 1 12 4.8C18.2 4.8 22 12 22 12a17.4 17.4 0 0 1-2.2 3.2m-5.6-1.1a2.8 2.8 0 0 1-4.3-3.6"/><path d="M3 3l18 18"/></svg>`,
  edit: `<svg viewBox="0 0 24 24"><path d="M12.5 20h7.5"/><path d="M16.2 3.8a2.1 2.1 0 0 1 3 3L7.5 18.5 3.5 19.5l1-4L16.2 3.8Z"/></svg>`,
  columns: `<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M12 3.5v17"/></svg>`,
  reply: `<svg viewBox="0 0 24 24"><path d="M9 14l-4.5-4.5L9 5"/><path d="M19.5 19.5V14a4.5 4.5 0 0 0-4.5-4.5H4.5"/></svg>`,
  duplicate: `<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11.5" height="11.5" rx="2"/><path d="M5.5 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v.5"/></svg>`,
  xray: `<svg viewBox="0 0 24 24"><path d="M3.5 7.5v-2a2 2 0 0 1 2-2h2M16.5 3.5h2a2 2 0 0 1 2 2v2M20.5 16.5v2a2 2 0 0 1-2 2h-2M7.5 20.5h-2a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="2.6"/><path d="M6.8 12s2.3-3.8 5.2-3.8 5.2 3.8 5.2 3.8-2.3 3.8-5.2 3.8-5.2-3.8-5.2-3.8Z"/></svg>`,
  home: `<svg viewBox="0 0 24 24"><path d="m3.5 9.5 8.5-6.8 8.5 6.8V19a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V9.5Z"/><path d="M9.5 21v-8h5v8"/></svg>`,
  table: `<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="2.5"/><path d="M3.5 9.2h17M3.5 14.8h17M9.2 3.5v17M14.8 3.5v17"/></svg>`,
  bookmark: `<svg viewBox="0 0 24 24"><path d="m18.5 20.5-6.5-4.6-6.5 4.6V5.5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v15Z"/></svg>`,
  sparkles: `<svg viewBox="0 0 24 24"><path d="m12 3-1.8 5.4a2 2 0 0 1-1.3 1.3L3.5 11.5l5.4 1.8a2 2 0 0 1 1.3 1.3L12 20l1.8-5.4a2 2 0 0 1 1.3-1.3l5.4-1.8-5.4-1.8a2 2 0 0 1-1.3-1.3L12 3Z"/><path d="M5 3.5v3.5M3.25 5.25h3.5"/></svg>`,
  sliders: `<svg viewBox="0 0 24 24"><path d="M4.5 20.5v-6M4.5 10.5v-7M12 20.5v-8M12 8.5v-5M19.5 20.5v-4M19.5 12.5v-9"/><path d="M2 14.5h5M9.5 8.5h5M17 16.5h5"/></svg>`,
  moreHorizontal: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="18.5" cy="12" r="1.4" fill="currentColor"/><circle cx="5.5" cy="12" r="1.4" fill="currentColor"/></svg>`,
  pin: `<svg viewBox="0 0 24 24"><path d="M12 17v4.5"/><path d="M5.5 17h13v-1.7a2 2 0 0 0-1.1-1.8l-1.6-.8a2 2 0 0 1-1.1-1.8V6h.8a2 2 0 0 0 0-3.5h-7a2 2 0 0 0 0 3.5h.8v4.9a2 2 0 0 1-1.1 1.8l-1.6.8a2 2 0 0 0-1.1 1.8V17Z"/></svg>`
};

function injectIcons(root = document) {
  root.querySelectorAll(".ic[data-i]").forEach((el) => {
    const name = el.dataset.i;
    if (ICONS[name]) el.innerHTML = ICONS[name];
  });
}

/* ==========================================================================
   2. CONSTANTES Y ESTADO GLOBAL
   ========================================================================== */
const FONTS = [
  { label: "Georgia (Literaria)", value: "Georgia" },
  { label: "Merriweather", value: "Merriweather" },
  { label: "Garamond", value: "Garamond" },
  { label: "Baskerville", value: "Baskerville" },
  { label: "Lora", value: "Lora" },
  { label: "Crimson Text", value: "Crimson Text" },
  { label: "Playfair Display", value: "Playfair Display" },
  { label: "Book Antiqua", value: "Book Antiqua" },
  { label: "Roboto", value: "Roboto" },
  { label: "Trebuchet MS", value: "Trebuchet MS" },
  { label: "JetBrains Mono", value: "JetBrains Mono" },
  { label: "Cómica / Guion", value: "Comic Sans MS" },
  { label: "Literata", value: "Literata" },
  { label: "Alegreya", value: "Alegreya" },
  { label: "Cormorant Garamond", value: "Cormorant Garamond" },
  { label: "Libre Caslon Text", value: "Libre Caslon Text" },
  { label: "Nunito", value: "Nunito" },
  { label: "Times New Roman", value: "Times New Roman" },
  { label: "Palatino Linotype", value: "Palatino Linotype" },
  { label: "Segoe UI Variable", value: "Segoe UI Variable Text" },
  { label: "Inter / Sans", value: "Inter" },
  { label: "Arial", value: "Arial" },
  { label: "Courier Prime", value: "Courier Prime" },
  { label: "Consolas (Mono)", value: "Consolas" }
];

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 48, 60];

const PALETTE_COLORS = [
  "#6889B5", "#529E78", "#C98F45", "#B86273", "#8B6FC0",
  "#4EA8B4", "#D4724E", "#7C9860", "#C4A24E", "#9E788F",
  "#E4E4E7", "#1F1F23", "#EF4444", "#F59E0B", "#10B981"
];

const HIGHLIGHT_COLORS = [
  "rgba(250, 204, 21, 0.35)", "rgba(74, 222, 128, 0.32)", "rgba(96, 165, 250, 0.35)",
  "rgba(244, 114, 182, 0.35)", "rgba(192, 132, 252, 0.35)", "rgba(251, 146, 60, 0.35)",
  "rgba(45, 212, 191, 0.32)", "rgba(248, 113, 113, 0.35)", "rgba(163, 230, 53, 0.32)",
  "rgba(201, 143, 69, 0.35)"
];

const SHORTCUT_LABELS = {
  save: "Guardar proyecto",
  save_as: "Guardar proyecto como…",
  open: "Abrir proyecto",
  new: "Nuevo proyecto",
  export_pdf: "Exportar a PDF",
  paste_plain: "Pegar sin formato",
  focus: "Alternar Modo Foco",
  toggle_wiki: "Mostrar / Ocultar Wiki",
  toggle_layers: "Mostrar / Ocultar Capas",
  toggle_scraps: "Mostrar / Ocultar Recortes",
  toggle_toolbar: "Mostrar / Ocultar Herramientas",
  add_note: "Anclar nota de capa al párrafo",
  new_ficha: "Nueva ficha en Wiki",
  send_scrap: "Mandar selección a Recortes",
  scene_break: "Insertar separador de escena",
  zoom_in: "Acercar hoja (Zoom +)",
  zoom_out: "Alejar hoja (Zoom -)",
  settings: "Abrir Ajustes"
};

const DEFAULT_SHORTCUTS = {
  save: "Ctrl+S",
  save_as: "Ctrl+Shift+S",
  open: "Ctrl+O",
  new: "Ctrl+N",
  export_pdf: "Ctrl+P",
  paste_plain: "Ctrl+Shift+V",
  focus: "F11",
  toggle_wiki: "Ctrl+1",
  toggle_layers: "Ctrl+2",
  toggle_scraps: "Ctrl+3",
  toggle_toolbar: "Ctrl+4",
  add_note: "Ctrl+Shift+M",
  new_ficha: "Ctrl+Shift+F",
  send_scrap: "Ctrl+Shift+R",
  scene_break: "Ctrl+Shift+H",
  zoom_in: "Ctrl+=",
  zoom_out: "Ctrl+-",
  settings: "Ctrl+,"
};

const DEFAULT_TEMPLATES_CATALOG = [
  {
    id: "blanco",
    name: "Lienzo en Blanco",
    badge: "Rápido",
    icon: "filePlus",
    accent: "#6889B5",
    description: "Un documento limpio con 1 sección y su Capa Base lista para empezar a redactar o tomar apuntes desde cero sin distracciones.",
    meta: "1 sección · 2 capas · 0 fichas"
  },
  {
    id: "investigacion",
    name: "Investigación Académica",
    badge: "Académico",
    icon: "layers",
    accent: "#529E78",
    description: "Estructura con Introducción, Marco Teórico y Conclusiones. Incluye citas al pie [1], tabla comparativa y fichas bibliográficas.",
    meta: "3 secciones · Citas y Tabla · 3 fichas"
  },
  {
    id: "informe",
    name: "Informe Estratégico",
    badge: "Ejecutivo",
    icon: "table",
    accent: "#C98F45",
    description: "Diseñado para reportes ejecutivos y diagnósticos: Resumen Ejecutivo, Análisis de Indicadores con tabla de métricas y Plan de Acción.",
    meta: "3 secciones · Tabla KPI · 3 fichas"
  },
  {
    id: "estudio",
    name: "Estudio Analítico",
    badge: "Estudio",
    icon: "sliders",
    accent: "#5B8A9A",
    description: "Cuaderno de estudio profundo con Hipótesis, Evidencia Empírica, matriz de variables y base de datos de fuentes verificables en la Wiki.",
    meta: "3 secciones · Matriz de datos · 2 fichas"
  },
  {
    id: "novela",
    name: "Novela / Ficción Literaria",
    badge: "Narrativa",
    icon: "book",
    accent: "#B88446",
    description: "Estructura en 3 capítulos con capas independientes de Estructura/Trama y Corrección de Estilo, más fichas de Personajes y Lugares.",
    meta: "3 capítulos · 3 capas/cap · 3 fichas"
  },
  {
    id: "guion",
    name: "Guion / Crónica Escénica",
    badge: "Escénico",
    icon: "scroll",
    accent: "#B86273",
    description: "Dividido en Acto I, Acto II y Acto III con capas dedicadas a Acotaciones de Dirección, Subtexto y Ritmo de Diálogos.",
    meta: "3 actos · 3 capas/acto · 2 fichas"
  },
  {
    id: "demo",
    name: "El Archivo de los Espejos (Muestra)",
    badge: "Ejemplo",
    icon: "wand",
    accent: "#7A6B9E",
    description: "Proyecto completo con notas al margen, fichas con propiedades estructuradas, recortes y texto preparado para probar Rayos X y Pizarra.",
    meta: "2 capítulos · 258 palabras · 4 fichas"
  }
];

const state = {
  project: {
    version: "2.0.0-beta2",
    document: {
      title: "",
      active_layer_id: "layer_base",
      active_sheet_id: "sheet_1",
      updated_at: "",
      sheets: [{ id: "sheet_1", title: "Capítulo 1", active_layer_id: "layer_base", pages: ["<p><br></p>"], layers: [] }]
    },
    fichas: [],
    layers: [],
    scraps: []
  },
  config: {
    theme: "grafito",
    show_home_on_startup: true,
    panels: { wiki: true, layers: true, scraps: true, toolbar: true },
    ribbon_collapsed: false,
    focus_level: 0,
    xray_mode: false,
    autoformat: {
      scene_divider: true,
      em_dash: true,
      dash_start: "dialogue",
      auto_numbered: true,
      mini_toolbar: true,
      sanitize_paste: true
    },
    page: { view_mode: "pages", margin: "normal", auto_pagination: true },
    editor: { font_family: "Georgia", font_size: 16, line_height: 1.75, zoom: 100 },
    autosave: { enabled: true, delay_ms: 800 },
    backups: { on_manual_save: false },
    parallel_sync_scroll: true,
    layout: { left_width: 268, right_width: 292, scraps_height: 150 },
    shortcuts: { ...DEFAULT_SHORTCUTS }
  },
  meta: {
    filePath: "",
    fileName: "proyecto_datos.json",
    dirty: false,
    openedFromCli: false
  },
  ui: {
    homeOpen: false,
    homeActiveTab: "recent",
    creatingProject: false,
    recentProjects: [],
    projectTemplates: [...DEFAULT_TEMPLATES_CATALOG],
    homeSearch: "",
    fichaSearch: "",
    fichaCategory: "ALL",
    editingFichaId: null,
    editingFichaImage: "",
    editingFichaProps: [],
    editingLayerId: null,
    selectedFichaColor: "#6889B5",
    selectedLayerColor: "#C98F45",
    citationMode: "footnote",
    parallelLayerId: null,
    scrapsCollapsed: false,
    activePageIndex: 0,
    draggedLayerId: null,
    draggedScrapId: null,
    draggedSelectionText: "",
    draggedCorkSheetId: null,
    foreColor: "#E4E4E7",
    backColor: "rgba(250, 204, 21, 0.35)",
    paletteMode: null,
    capturingShortcutKey: null,
    dialogCallback: null
  }
};

let pyBridge = null;
let saveTimer = null;
let configTimer = null;
let savedSelectionRange = null; // Selección activa no colapsada para aplicar fuente/tamaño/color
let lastCaretRange = null;      // Último cursor dentro del editor
let selectedImageEl = null;
let activeTableCellEl = null;
let projectRevision = 0;
let saveInFlight = null;
let leaveInFlight = null;
const sessionStartedAt = performance.now();

function updateDirtyIndicator() {
  document.getElementById("dirty-marker").hidden = !state.meta.dirty;
  document.title = `${state.project.document.title || "Strata"}${state.meta.dirty ? " •" : ""} — Strata`;
  pyBridge?.setDirty(state.meta.dirty);
}

async function confirmPendingChanges() {
  clearTimeout(saveTimer);
  if (saveInFlight) await saveInFlight;
  clearTimeout(saveTimer);
  if (!state.meta.dirty) return true;
  try {
    const result = await apiPost("/api/confirm-unsaved", {});
    if (result.choice === "discard") return true;
    if (result.choice === "save") return await commitProjectSave(true);
  } catch (err) {
    showToast("No se pudo confirmar el cierre. El proyecto permanece abierto.");
  }
  return false;
}

window.__strataRequestClose = function () {
  if (!pyBridge || !document.body || document.body.classList.contains("booting")) return false;
  if (leaveInFlight || state.ui.creatingProject) {
    pyBridge.finishClose(false);
    return true;
  }
  leaveInFlight = (async () => {
    let accepted = false;
    try {
      accepted = await confirmPendingChanges();
      if (accepted) {
        clearTimeout(configTimer);
        await apiPost("/api/config", state.config);
      }
    } catch (err) {
      accepted = false;
      showToast("No se pudo completar el cierre. Inténtalo nuevamente.");
    } finally {
      leaveInFlight = null;
      pyBridge.finishClose(accepted);
    }
  })();
  return true;
};

/* ==========================================================================
   3. CONEXIÓN CON BACKEND PYTHON (QWEBCHANNEL + HTTP FALLBACK)
   ========================================================================== */
function _strataEscHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function _strataSafeCssColor(val, fallback = "#6889B5") {
  const s = String(val ?? "").trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(s) || /^rgba?\([0-9.,\s%]+\)$/.test(s) || /^[a-zA-Z]{3,20}$/.test(s)) {
    return s;
  }
  return fallback;
}

function _strataSanitizeHtml(rawHtml) {
  const html = String(rawHtml ?? "");
  if (!html) return "";
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const blocked = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "LINK", "META", "BASE"]);
  const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_ELEMENT);
  const toRemove = [];
  let node = walker.nextNode();
  while (node) {
    if (blocked.has(node.tagName)) {
      toRemove.push(node);
    } else {
      for (const attr of Array.from(node.attributes)) {
        const name = attr.name.toLowerCase();
        const val = String(attr.value || "").trim().toLowerCase();
        if (name.startsWith("on") || name === "srcdoc") {
          node.removeAttribute(attr.name);
        } else if ((name === "href" || name === "src" || name === "xlink:href") && (val.startsWith("javascript:") || val.startsWith("vbscript:") || val.startsWith("data:text/html"))) {
          node.removeAttribute(attr.name);
        }
      }
    }
    node = walker.nextNode();
  }
  for (const el of toRemove) el.remove();
  return tpl.innerHTML;
}

if (typeof window !== "undefined" && typeof window.fetch === "function" && !window.__strataTokenFetchPatched) {
  window.__strataTokenFetchPatched = true;
  const _origFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    const token = window.strataDesktop?.apiToken || "";
    if (token) {
      const urlStr = typeof input === "string" ? input : (input?.url || "");
      const isLocalApi = urlStr.startsWith("/api/") || urlStr.startsWith(`${location.origin}/api/`);
      if (isLocalApi) {
        const nextInit = init ? { ...init } : {};
        const hdrs = new Headers(nextInit.headers || (typeof input !== "string" && input?.headers) || undefined);
        if (!hdrs.has("X-Strata-Token")) hdrs.set("X-Strata-Token", token);
        nextInit.headers = hdrs;
        return _origFetch(input, nextInit);
      }
    }
    return _origFetch(input, init);
  };
}

async function apiGet(url) {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return await res.json();
}

async function apiPost(url, body = {}) {
  const headers = { "Content-Type": "application/json" };
  if (window.strataDesktop?.apiToken) {
    headers["X-Strata-Token"] = window.strataDesktop.apiToken;
  }
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body)
  });
  return await res.json();
}

function normalizeAegisIconStyle(style) {
  return style === "translucent" ? "translucent" : "vivid";
}

function applyAegisThemeState(themeId) {
  const clean = typeof themeId === "string" && themeId.trim() ? themeId.trim() : "";
  if (!clean) return "";
  window.__strataDesiredAegisTheme = clean;
  const isFrosted = clean === "theme-frosted";
  if (document.documentElement) {
    document.documentElement.dataset.aegisTheme = clean;
    document.documentElement.classList.toggle("aegis-theme-frosted", isFrosted);
  }
  if (document.body) {
    document.body.dataset.aegisTheme = clean;
    document.body.classList.toggle("aegis-theme-frosted", isFrosted);
  }
  return clean;
}

function applyAegisIconStyle(iconStyle) {
  const clean = normalizeAegisIconStyle(iconStyle);
  if (document.body) {
    document.body.dataset.iconStyle = clean;
    document.body.classList.toggle("icons-translucent", clean === "translucent");
    document.body.classList.toggle("icons-vivid", clean !== "translucent");
  }
  return clean;
}

function applyAegisHostState(prefs = {}) {
  if (!prefs || typeof prefs !== "object") return;
  const hostTheme = prefs.theme || window.__strataDesiredAegisTheme || window.strataDesktop?.aegisTheme;
  if (hostTheme) {
    applyAegisThemeState(hostTheme);
  }
  const hostIconStyle = prefs.icon_style || window.strataDesktop?.aegisIconStyle;
  if (hostIconStyle) {
    applyAegisIconStyle(hostIconStyle);
  }
  const rawLang = prefs.language || window.strataDesktop?.aegisLanguage;
  if (rawLang === "es" || rawLang === "en" || String(rawLang || "").toLowerCase().startsWith("en")) {
    const lang = String(rawLang).toLowerCase().startsWith("en") ? "en" : "es";
    if (state?.config) {
      state.config.language = lang;
    }
    try {
      localStorage.setItem("strata_language", lang);
    } catch (_) {}
    if (document.documentElement) {
      document.documentElement.lang = lang;
    }
    if (window.StrataI18n && typeof window.StrataI18n.setLanguage === "function" && window.StrataI18n.language !== lang) {
      window.StrataI18n.setLanguage(lang);
    }
  }
}

function wrapAegisThemeSetter(fnName) {
  const fn = window[fnName];
  if (typeof fn !== "function" || fn.__strataWrapped) return;
  const wrapped = (themeId) => {
    const requested = typeof themeId === "string" ? themeId.trim() : "";
    const res = fn(themeId);
    if (requested === "theme-frosted") {
      applyAegisThemeState("theme-frosted");
      return "theme-frosted";
    }
    if (requested) {
      applyAegisThemeState(document.body?.dataset?.aegisTheme || requested);
    }
    return res;
  };
  wrapped.__strataWrapped = true;
  window[fnName] = wrapped;
}

function installAegisSyncHook() {
  wrapAegisThemeSetter("__aegisSyncTheme");
  wrapAegisThemeSetter("__aegisSetTheme");
  if (window.__strataDesiredAegisTheme === "theme-frosted" && document.body?.dataset?.aegisTheme !== "theme-frosted") {
    applyAegisThemeState("theme-frosted");
  }
}

window.__strataApplyHostState = applyAegisHostState;
window.addEventListener("aegis:apply-strata-prefs", (e) => {
  applyAegisHostState(e?.detail || {});
});

function initBridgeAndBoot() {
  applyAegisHostState({
    theme: window.strataDesktop?.aegisTheme,
    icon_style: window.strataDesktop?.aegisIconStyle,
    language: window.strataDesktop?.aegisLanguage,
    ...(window.strataDesktop?.aegisStrataPrefs || {})
  });
  queueMicrotask(installAegisSyncHook);
  window.addEventListener("load", installAegisSyncHook, { once: true });

  injectIcons(document);
  populateFontSelects();
  populateSizePopover();

  if (typeof qt !== "undefined" && qt.webChannelTransport && typeof QWebChannel !== "undefined") {
    try {
      new QWebChannel(qt.webChannelTransport, (channel) => {
        pyBridge = channel.objects.pyBridge;
        window.pyBridge = pyBridge;
        updateDirtyIndicator();
      });
    } catch (err) {
      console.warn("QWebChannel fallback a HTTP:", err);
    }
  }

  bootApplication();
}

async function bootApplication() {
  try {
    const [cfg, proj, catalog] = await Promise.all([
      apiGet("/api/config"),
      apiGet("/api/state"),
      apiGet("/api/projects").catch(() => ({ recent: [], templates: DEFAULT_TEMPLATES_CATALOG }))
    ]);
    applyConfigObject(cfg);
    if (window.strataDesktop?.aegisLanguage === "en" || window.strataDesktop?.aegisLanguage === "es") {
      state.config.language = window.strataDesktop.aegisLanguage;
    }
    applyProjectObject(proj);
    state.meta.openedFromCli = Boolean(proj && proj._opened_from_cli);
    state.ui.recentProjects = Array.isArray(catalog.recent) ? catalog.recent : [];
    state.ui.projectTemplates =
      Array.isArray(catalog.templates) && catalog.templates.length
        ? catalog.templates
        : [...DEFAULT_TEMPLATES_CATALOG];
  } catch (err) {
    console.error("Error al iniciar estado:", err);
  } finally {
    initEventListeners();
    if (window.strataDesktop?.aegisStrataPrefs && typeof window.__aegisApplyStrataPrefs === "function") {
      try {
        window.__aegisApplyStrataPrefs({ ...window.strataDesktop.aegisStrataPrefs, _fromBoot: true });
      } catch (_err) {}
    }
    renderAll(true);
    if (state.config.show_home_on_startup !== false && !state.meta.openedFromCli) {
      openHomeScreen(false);
    }
    installAegisSyncHook();
    applyAegisHostState({
      theme: window.strataDesktop?.aegisTheme,
      icon_style: window.strataDesktop?.aegisIconStyle,
      language: window.strataDesktop?.aegisLanguage,
      ...(window.strataDesktop?.aegisStrataPrefs || {})
    });
    document.body.classList.remove("booting");
  }
}

// Snapshot invocado por main.py en closeEvent antes de cerrar la ventana
window.__strataSnapshot = function () {
  syncDOMPagesToState();
  return JSON.stringify({
    project: buildProjectPayload(),
    config: state.config
  });
};

/* ==========================================================================
   4. UTILIDADES GENERALES Y CAPAS INDEPENDIENTES POR HOJA/CAPÍTULO
   ========================================================================== */
function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function nowHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getByPath(obj, dotPath) {
  return dotPath.split(".").reduce((acc, k) => (acc && acc[k] !== undefined ? acc[k] : undefined), obj);
}

function setByPath(obj, dotPath, val) {
  const parts = dotPath.split(".");
  const last = parts.pop();
  const target = parts.reduce((acc, k) => {
    if (!acc[k] || typeof acc[k] !== "object") acc[k] = {};
    return acc[k];
  }, obj);
  target[last] = val;
}

function showToast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("open");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => t.classList.remove("open"), 2400);
}

function setSaveStatus(statusText, cls = "") {
  const el = document.getElementById("save-indicator");
  if (!el) return;
  el.textContent = statusText;
  el.className = `save-indicator ${cls}`.trim();
}

function stripEphemeralHtml(rawHtml) {
  const tmp = document.createElement("div");
  tmp.innerHTML = rawHtml || "";
  tmp.querySelectorAll("span.ficha-ref, span.xray-repeat").forEach((sp) => {
    const keptStyle = ["font-size", "font-family", "color", "background-color"]
      .filter((prop) => sp.style.getPropertyValue(prop))
      .map((prop) => `${prop}: ${sp.style.getPropertyValue(prop)}`)
      .join("; ");
    if (keptStyle) {
      const cleanSpan = document.createElement("span");
      cleanSpan.setAttribute("style", keptStyle);
      cleanSpan.append(...sp.childNodes);
      sp.replaceWith(cleanSpan);
    } else {
      sp.replaceWith(...sp.childNodes);
    }
  });
  tmp.querySelectorAll(".drop-target, .anchor-flash, .img-selected, .xray-dialogue").forEach((el) => {
    el.classList.remove("drop-target", "anchor-flash", "img-selected", "xray-dialogue");
    if (el.getAttribute("class") === "") el.removeAttribute("class");
  });
  return tmp.innerHTML;
}

function createDefaultSheetLayers() {
  return [
    {
      id: "layer_base",
      name: "Capa Base (Texto Final)",
      color: "#6889B5",
      visible: true,
      opacity: 100,
      is_base: true,
      order: 0,
      description: "Manuscrito definitivo de este capítulo.",
      overlay_html: "",
      annotations: []
    },
    {
      id: uid("layer"),
      name: "Notas de Capítulo",
      color: "#C98F45",
      visible: true,
      opacity: 95,
      is_base: false,
      order: 1,
      description: "Anotaciones al margen exclusivas de este capítulo.",
      overlay_html: "<p><br></p>",
      annotations: []
    }
  ];
}

function ensureSheetLayersStructure(sheet) {
  if (!sheet) return [];
  if (!Array.isArray(sheet.layers) || sheet.layers.length === 0) {
    sheet.layers = createDefaultSheetLayers();
  }
  if (!sheet.layers.some((l) => l.is_base || l.id === "layer_base")) {
    sheet.layers.unshift({
      id: "layer_base",
      name: "Capa Base (Texto Final)",
      color: "#6889B5",
      visible: true,
      opacity: 100,
      is_base: true,
      order: 0,
      description: "Manuscrito definitivo de este capítulo.",
      overlay_html: "",
      annotations: []
    });
  }
  if (!sheet.active_layer_id || !sheet.layers.some((l) => l.id === sheet.active_layer_id)) {
    sheet.active_layer_id = sheet.layers.find(l => l.is_base).id;
  }
  return sheet.layers;
}

function getActiveSheet() {
  const sheets = state.project.document.sheets || [];
  if (!sheets.length) {
    sheets.push({
      id: "sheet_1",
      title: "Capítulo 1",
      active_layer_id: "layer_base",
      pages: ["<p><br></p>"],
      layers: createDefaultSheetLayers()
    });
  }
  const active = sheets.find((s) => s.id === state.project.document.active_sheet_id) || sheets[0];
  ensureSheetLayersStructure(active);
  return active;
}

function getSheetLayers(sheet = getActiveSheet()) {
  return ensureSheetLayersStructure(sheet);
}

function getActiveLayerId() {
  const sheet = getActiveSheet();
  return sheet.active_layer_id || "layer_base";
}

function setActiveLayerId(layerId) {
  const sheet = getActiveSheet();
  sheet.active_layer_id = layerId || "layer_base";
  state.project.document.active_layer_id = sheet.active_layer_id;
}

function getActiveLayer() {
  const sheet = getActiveSheet();
  const layers = getSheetLayers(sheet);
  return (
    layers.find((l) => l.id === sheet.active_layer_id) ||
    layers.find((l) => l.is_base) ||
    layers[0]
  );
}

function getSortedLayers(sheet = getActiveSheet()) {
  return [...getSheetLayers(sheet)].sort((a, b) => {
    if (a.is_base && !b.is_base) return 1;
    if (!a.is_base && b.is_base) return -1;
    return (b.order ?? 0) - (a.order ?? 0);
  });
}

/* ==========================================================================
   5. CARGA Y GUARDADO DE PROYECTO Y CONFIG_USUARIO.JSON
   ========================================================================== */
function applyConfigObject(cfg) {
  if (!cfg || typeof cfg !== "object") return;
  state.config = {
    ...state.config,
    ...cfg,
    panels: { ...state.config.panels, ...(cfg.panels || {}) },
    autoformat: { ...state.config.autoformat, ...(cfg.autoformat || {}) },
    page: { ...state.config.page, ...(cfg.page || {}) },
    editor: { ...state.config.editor, ...(cfg.editor || {}) },
    autosave: { ...state.config.autosave, ...(cfg.autosave || {}) },
    backups: { ...state.config.backups, ...(cfg.backups || {}) },
    layout: { ...state.config.layout, ...(cfg.layout || {}) },
    shortcuts: { ...DEFAULT_SHORTCUTS, ...(cfg.shortcuts || {}) }
  };
}

function applyProjectObject(data) {
  if (!data || typeof data !== "object") return;
  clearTimeout(saveTimer);
  projectRevision++;
  state.meta.dirty = false;
  savedSelectionRange = lastCaretRange = null;
  state.meta.filePath = data._file_path || state.meta.filePath;
  state.meta.fileName = data._file_name || state.meta.fileName;

  const doc = data.document || {};
  const legacyLayers = Array.isArray(data.layers) ? data.layers : [];

  const sheets = Array.isArray(doc.sheets) && doc.sheets.length
    ? doc.sheets.map((s) => {
        const sid = s.id || uid("sheet");
        let sheetLayers = Array.isArray(s.layers) && s.layers.length
          ? JSON.parse(JSON.stringify(s.layers))
          : null;
        if (!sheetLayers && legacyLayers.length) {
          sheetLayers = JSON.parse(JSON.stringify(legacyLayers)).map((l) => ({
            ...l,
            annotations: (l.annotations || []).filter((a) => !a.sheet_id || a.sheet_id === sid)
          }));
        }
        const sheetObj = {
          ...s,
          id: sid,
          title: s.title || "Capítulo",
          active_layer_id: s.active_layer_id || doc.active_layer_id || "layer_base",
          pages: Array.isArray(s.pages) && s.pages.length ? s.pages : [s.base_html || "<p><br></p>"],
          layers: sheetLayers || createDefaultSheetLayers()
        };
        ensureSheetLayersStructure(sheetObj);
        return sheetObj;
      })
    : [
        {
          id: "sheet_1",
          title: "Capítulo 1",
          active_layer_id: "layer_base",
          pages: ["<p><br></p>"],
          layers: createDefaultSheetLayers()
        }
      ];

  state.project = {
    ...data,
    version: "9.5",
    document: {
      ...doc,
      title: doc.title || "Proyecto sin título",
      active_layer_id: doc.active_layer_id || "layer_base",
      active_sheet_id: doc.active_sheet_id || sheets[0].id,
      updated_at: doc.updated_at || "",
      sheets
    },
    fichas: Array.isArray(data.fichas) ? data.fichas : [],
    layers: sheets[0].layers,
    scraps: Array.isArray(data.scraps) ? data.scraps : []
  };

  state.ui.activePageIndex = 0;
  state.ui.parallelLayerId = null;
  state.ui.fichaCategory = "ALL";
  window.StrataV8?.loadProject();
  setSaveStatus("Guardado");
}

function syncDOMPagesToState() {
  const sheet = getActiveSheet();
  if (!sheet) return;
  const editors = [...document.querySelectorAll("#pages-stack .page-editor")];
  if (editors.length > 0) {
    sheet.pages = editors.map((ed) => stripEphemeralHtml(ed.innerHTML));
  }
  const parallelEd = document.getElementById("parallel-editor");
  const parallelPane = document.getElementById("parallel-pane");
  if (parallelEd && parallelPane && !parallelPane.hidden && state.ui.parallelLayerId) {
    const pLayer = getSheetLayers(sheet).find((l) => l.id === state.ui.parallelLayerId);
    if (pLayer) {
      pLayer.overlay_html = stripEphemeralHtml(parallelEd.innerHTML);
    }
  }
  state.project.layers = sheet.layers;
}

function buildProjectPayload() {
  syncDOMPagesToState();
  state.project.document.updated_at = new Date().toISOString();
  return JSON.parse(JSON.stringify(state.project));
}

function scheduleProjectSave() {
  projectRevision++;
  state.meta.dirty = true;
  updateDirtyIndicator();
  clearTimeout(saveTimer);
  if (!state.config.autosave.enabled) {
    setSaveStatus("Sin guardar", "dirty");
    return;
  }
  setSaveStatus("Guardando…", "dirty");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => commitProjectSave(false), state.config.autosave.delay_ms || 800);
}

async function commitProjectSave(manual = false) {
  clearTimeout(saveTimer);
  if (saveInFlight) {
    await saveInFlight;
    if (!state.meta.dirty) return true;
    return commitProjectSave(manual);
  }
  const revision = projectRevision;
  const payload = buildProjectPayload();
  saveInFlight = (async () => {
  try {
    const res = await apiPost("/api/save", payload);
    if (res && res.ok) {
      state.meta.dirty = revision !== projectRevision;
      state.meta.filePath = res.file_path || state.meta.filePath;
      state.meta.fileName = res.file_name || state.meta.fileName;
      setSaveStatus(state.meta.dirty ? "Sin guardar" : "Guardado", state.meta.dirty ? "dirty" : "");
      renderTopChrome();
      if (manual) {
        if (state.config.backups.on_manual_save) {
          await apiPost("/api/file/backup", { payload });
          showToast(`Guardado + copia en backups/ (${state.meta.fileName})`);
        } else {
          showToast(`Guardado en ${state.meta.fileName}`);
        }
      }
      return !state.meta.dirty;
    } else {
      setSaveStatus("Error", "error");
    }
  } catch (err) {
    console.error("Error guardando proyecto:", err);
    setSaveStatus("Error", "error");
  }
  return false;
  })();
  try { return await saveInFlight; }
  finally { saveInFlight = null; updateDirtyIndicator(); }
}

function scheduleConfigSave() {
  clearTimeout(configTimer);
  configTimer = setTimeout(async () => {
    try {
      await apiPost("/api/config", state.config);
    } catch (e) {
      console.warn("No se pudo guardar config_usuario.json:", e);
    }
  }, 250);
}

/* ==========================================================================
   6. PANTALLA DE INICIO / GESTOR DE PROYECTOS Y ACCIONES DE ARCHIVO NATIVO
   ========================================================================== */
function formatRelativeTime(isoStr) {
  if (!isoStr) return "Reciente";
  const dt = new Date(isoStr);
  if (isNaN(dt.getTime())) return "Reciente";
  const diffSec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (diffSec < 60) return "Hace instantes";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `Hace ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Hace ${hrs} h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `Hace ${days} día${days === 1 ? "" : "s"}`;
  return dt.toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" });
}

async function openHomeScreen(refreshFromServer = true) {
  closeAllMenusAndPopovers();
  hideMiniToolbar();
  deselectImage();

  // Mostrar la pantalla de Inicio de forma inmediata para evitar parpadeos o dobles clics
  state.ui.homeOpen = true;
  document.body.classList.add("home-open");
  document.body.classList.add("aegis-on-home");
  window.__aegisSyncHomeState?.();
  const homeEl = document.getElementById("home-screen");
  if (homeEl) {
    homeEl.setAttribute("aria-hidden", "false");
    homeEl.scrollTop = 0;
  }
  renderHomeScreen();
  requestAnimationFrame(() => {
    if (state.ui.homeOpen && homeEl) {
      homeEl.scrollTop = 0;
    }
  });

  if (refreshFromServer) {
    try {
      const catalog = await apiGet("/api/projects");
      if (catalog && catalog.ok) {
        state.ui.recentProjects = Array.isArray(catalog.recent) ? catalog.recent : [];
        if (Array.isArray(catalog.templates) && catalog.templates.length) {
          state.ui.projectTemplates = catalog.templates;
        }
      }
    } catch (err) {
      console.warn("No se pudo refrescar catálogo de proyectos:", err);
    }
    if (state.ui.homeOpen) {
      renderHomeScreen();
      requestAnimationFrame(() => {
        if (state.ui.homeOpen && homeEl) {
          homeEl.scrollTop = 0;
        }
      });
    }
  }
}

function closeHomeScreen() {
  state.ui.homeOpen = false;
  document.body.classList.remove("home-open");
  document.body.classList.remove("aegis-on-home");
  window.__aegisSyncHomeState?.();
  const homeEl = document.getElementById("home-screen");
  if (homeEl) homeEl.setAttribute("aria-hidden", "true");
  requestAnimationFrame(() => renderMarginNotes());
}

function toggleHomeScreen() {
  if (state.ui.homeOpen) {
    closeHomeScreen();
  } else {
    openHomeScreen(true);
  }
}

async function createProjectFromTemplate(templateId = "blanco") {
  if (state.ui.creatingProject || leaveInFlight) return;
  state.ui.creatingProject = true;
  clearTimeout(saveTimer);

  const titleInput = document.getElementById("home-new-title");
  const customTitle = titleInput ? titleInput.value.trim() : "";

  try {
    if (!await confirmPendingChanges()) return;
    const res = await apiPost("/api/file/new-template", {
      template_id: templateId || "blanco",
      title: customTitle
    });
    if (res && res.ok && res.state) {
      if (titleInput) titleInput.value = "";
      state.config.page.view_mode = "pages";
      state.meta.dirty = false;
      state.ui.planningView = null;
      applyProjectObject(res.state);
      // El DOM aún representa el proyecto anterior: reconstruir antes de sincronizar.
      closeHomeScreen();
      renderAll(true);
      requestAnimationFrame(() => {
        const firstEd = document.querySelector("#pages-stack .page-editor");
        if (firstEd) firstEd.focus();
      });
      showToast(`Proyecto creado: «${state.project.document.title}»`);
      return true;
    } else {
      showToast(res?.error || "No se pudo crear el proyecto");
    }
  } catch (err) {
    console.error("Error creando proyecto desde plantilla:", err);
    showToast("Error al crear el proyecto desde la plantilla");
  } finally {
    state.ui.creatingProject = false;
  }
}

function promptWordImportOptions(preview) {
  const tr = (s) => (window.StrataI18n?.t ? StrataI18n.t(s) : s);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const buildBody = (body, modal) => {
      modal.classList.add("word-import-dialog");
      const meta = document.createElement("p");
      meta.className = "word-import-meta";
      const wordsTxt = Number(preview.words_count || 0).toLocaleString("es-AR");
      meta.textContent = `${preview.source_name || "Documento.docx"} · ${wordsTxt} palabras`;
      body.appendChild(meta);

      const titleWrap = document.createElement("label");
      titleWrap.className = "v8-field";
      titleWrap.textContent = tr("Título del proyecto");
      const titleInput = document.createElement("input");
      titleInput.type = "text";
      titleInput.className = "s-input full";
      titleInput.value = preview.detected_title || "";
      titleWrap.appendChild(titleInput);
      body.appendChild(titleWrap);

      const secLabel = document.createElement("div");
      secLabel.className = "word-import-section-label";
      secLabel.textContent = tr("¿Cómo quieres abrir este documento?");
      body.appendChild(secLabel);

      const cardsWrap = document.createElement("div");
      cardsWrap.className = "word-import-cards";
      let chosenMode = "single";

      const chCount = Number(preview.chapters_count) || 1;
      const chNames = Array.isArray(preview.chapter_titles) ? preview.chapter_titles : [];
      const chPreview = chCount > 1
        ? `Se crearán ${chCount} hojas independientes: ${chNames.slice(0, 5).join(" · ")}${chCount > 5 ? "…" : ""}`
        : "Crea una pestaña por cada Título 1 o Capítulo (en este archivo se detectó 1 bloque principal).";

      const options = [
        {
          id: "single",
          title: tr("Todo en una sola hoja (Recomendado)"),
          desc: tr("Conserva todos los títulos, subtítulos y párrafos juntos en una única hoja continua, igual que en Word.")
        },
        {
          id: "chapters",
          title: tr("Separar en hojas por títulos principales / capítulos"),
          desc: chPreview
        }
      ];

      const secCount = Number(preview.sections_count) || 1;
      const secNames = Array.isArray(preview.section_titles) ? preview.section_titles : [];
      if (secCount > chCount && secCount > 1) {
        options.push({
          id: "sections",
          title: tr("Separar también por subtítulos (Título 1 y Título 2)"),
          desc: `Se crearán ${secCount} hojas independientes: ${secNames.slice(0, 5).join(" · ")}${secCount > 5 ? "…" : ""}`
        });
      }

      const cardEls = [];
      const selectMode = (modeId) => {
        chosenMode = modeId;
        cardEls.forEach((c) => {
          const active = c.dataset.importMode === modeId;
          c.classList.toggle("selected", active);
          c.setAttribute("aria-checked", String(active));
        });
      };

      options.forEach((opt) => {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "word-import-card";
        card.setAttribute("role", "radio");
        card.dataset.importMode = opt.id;
        card.innerHTML = `<span class="word-import-radio" aria-hidden="true"></span><span class="word-import-card-body"><strong></strong><small></small></span>`;
        card.querySelector("strong").textContent = opt.title;
        card.querySelector("small").textContent = opt.desc;
        card.addEventListener("click", () => selectMode(opt.id));
        card.addEventListener("dblclick", () => {
          selectMode(opt.id);
          submit();
        });
        cardEls.push(card);
        cardsWrap.appendChild(card);
      });
      selectMode("single");
      body.appendChild(cardsWrap);

      const actions = document.createElement("div");
      actions.className = "word-import-actions";
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn";
      cancelBtn.textContent = tr("Cancelar");
      cancelBtn.addEventListener("click", () => {
        finish(null);
        modal.close();
      });

      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "btn primary";
      okBtn.dataset.importConfirm = "1";
      okBtn.textContent = tr("Importar documento");
      const submit = () => {
        finish({
          split_mode: chosenMode,
          custom_title: titleInput.value.trim()
        });
        modal.close();
      };
      okBtn.addEventListener("click", submit);
      titleInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          submit();
        }
      });

      actions.append(cancelBtn, okBtn);
      body.appendChild(actions);
      modal.addEventListener("close", () => finish(null), { once: true });
      requestAnimationFrame(() => okBtn.focus());
    };

    if (window.StrataV8?.ui?.dialog) {
      window.StrataV8.ui.dialog(tr("Importar documento"), buildBody, true);
    } else {
      const dlg = document.createElement("dialog");
      dlg.className = "v8-dialog";
      const body = document.createElement("div");
      body.className = "v8-dialog-body";
      dlg.appendChild(body);
      document.body.appendChild(dlg);
      dlg.addEventListener("close", () => { dlg.remove(); syncModalActivity(); });
      buildBody(body, dlg);
      dlg.showModal();
      syncModalActivity();
    }
  });
}

async function applyOpenedOrImportedResult(res) {
  let finalRes = res;
  if (finalRes && finalRes.ok && finalRes.needs_import_options) {
    const choice = await promptWordImportOptions(finalRes);
    if (!choice) return false;
    finalRes = await apiPost("/api/file/import-word", {
      source_path: finalRes.source_path,
      split_mode: choice.split_mode,
      custom_title: choice.custom_title
    });
  }
  if (finalRes && finalRes.ok && finalRes.state) {
    state.meta.dirty = false;
    applyProjectObject(finalRes.state);
    closeHomeScreen();
    renderAll(true);
    apiGet("/api/projects").then((cat) => {
      if (cat && Array.isArray(cat.recent)) {
        state.ui.recentProjects = cat.recent;
        window.Strata10?.nav();
      }
    }).catch(() => {});
    showToast(
      finalRes.imported
        ? `Documento importado: ${finalRes.source_name || state.meta.fileName}`
        : `Proyecto abierto: ${state.meta.fileName}`
    );
    return true;
  }
  if (finalRes && !finalRes.cancelled && finalRes.error) {
    showToast(finalRes.error);
  }
  return false;
}

async function openRecentProject(filePath) {
  if (!filePath || state.ui.creatingProject || leaveInFlight) return;
  state.ui.creatingProject = true;
  clearTimeout(saveTimer);

  try {
    if (!await confirmPendingChanges()) return;
    const res = await apiPost("/api/file/open-recent", { path: filePath });
    if (res && res.ok) {
      await applyOpenedOrImportedResult(res);
    } else {
      showToast(res?.error || "No se encontró el archivo del proyecto");
    }
  } catch (err) {
    console.error("Error abriendo proyecto reciente:", err);
    showToast("No se pudo abrir el proyecto seleccionado");
  } finally {
    state.ui.creatingProject = false;
  }
}

async function removeRecentProject(filePath) {
  if (!filePath) return;
  try {
    const res = await apiPost("/api/file/remove-recent", { path: filePath });
    if (res && res.ok) {
      state.ui.recentProjects = Array.isArray(res.recent) ? res.recent : [];
      renderHomeScreen();
      showToast("Quitado de Proyectos Recientes");
    }
  } catch (err) {
    console.warn("No se pudo quitar de recientes:", err);
  }
}

async function togglePinRecentProject(filePath) {
  if (!filePath) return;
  try {
    const res = await apiPost("/api/file/pin-recent", { path: filePath });
    if (res && res.ok) {
      state.ui.recentProjects = Array.isArray(res.recent) ? res.recent : [];
      renderHomeScreen();
      showToast("Orden de proyectos actualizado");
    }
  } catch (err) {
    console.warn("No se pudo fijar el proyecto:", err);
  }
}

async function duplicateRecentProject(filePath) {
  if (!filePath) return;
  try {
    const res = await apiPost("/api/file/duplicate-recent", { path: filePath });
    if (res && res.ok) {
      state.ui.recentProjects = Array.isArray(res.recent) ? res.recent : [];
      renderHomeScreen();
      showToast("Proyecto duplicado");
    }
  } catch (err) {
    console.warn("No se pudo duplicar el proyecto:", err);
  }
}

function promptRenameRecentProject(rc) {
  openInputDialog(
    "Renombrar proyecto",
    "Escribe el nuevo título para este documento:",
    rc.title || "",
    async (newTitle) => {
      if (!newTitle || !newTitle.trim()) return;
      try {
        const res = await apiPost("/api/file/rename-recent", { path: rc.file_path, title: newTitle.trim() });
        if (res && res.ok) {
          state.ui.recentProjects = Array.isArray(res.recent) ? res.recent : [];
          if (rc.is_current) {
            state.project.document.title = newTitle.trim();
            renderTopChrome();
          }
          renderHomeScreen();
          showToast("Proyecto renombrado");
        }
      } catch (err) {
        console.warn("No se pudo renombrar:", err);
      }
    }
  );
}

async function deleteRecentProjectFromDisk(rc) {
  if (!rc || !rc.file_path) return;
  try {
    const res = await apiPost("/api/file/delete-recent", { path: rc.file_path });
    if (res && res.ok) {
      state.ui.recentProjects = Array.isArray(res.recent) ? res.recent : [];
      renderHomeScreen();
      showToast("Archivo eliminado del disco");
    }
  } catch (err) {
    console.warn("No se pudo eliminar del disco:", err);
  }
}

function openRecentCardMenu(x, y, rc) {
  openCustomContextMenu(x, y, [
    {
      label: "Ver ubicación en el disco",
      icon: "folderOpen",
      action: async () => {
        try {
          const result = pyBridge?.revealProject
            ? await new Promise((resolve) => pyBridge.revealProject(rc.file_path, (raw) => resolve(JSON.parse(raw))))
            : await apiPost("/api/file/reveal", { path: rc.file_path });
          if (!result.ok) showToast(result.error || "No se pudo abrir la ubicación.");
        } catch (err) { showToast("No se pudo abrir la ubicación."); }
      }
    },
    {
      label: rc.is_pinned ? "Desfijar de arriba" : "Fijar arriba",
      icon: "pin",
      action: () => togglePinRecentProject(rc.file_path)
    },
    {
      label: "Renombrar proyecto…",
      icon: "edit",
      action: () => promptRenameRecentProject(rc)
    },
    {
      label: "Duplicar proyecto",
      icon: "duplicate",
      action: () => duplicateRecentProject(rc.file_path)
    },
    { sep: true },
    {
      label: "Quitar de recientes",
      icon: "x",
      action: () => removeRecentProject(rc.file_path)
    },
    {
      label: "Eliminar del disco",
      icon: "trash",
      danger: true,
      disabled: Boolean(rc.is_current),
      action: () => deleteRecentProjectFromDisk(rc)
    }
  ]);
}

function switchHomeTab(tabName) {
  state.ui.homeActiveTab = tabName === "templates" ? "templates" : "recent";
  const isRec = state.ui.homeActiveTab === "recent";
  const btnRec = document.getElementById("home-tab-recent");
  const btnTpl = document.getElementById("home-tab-templates");
  const paneRec = document.getElementById("home-pane-recent");
  const paneTpl = document.getElementById("home-pane-templates");
  if (btnRec) {
    btnRec.classList.toggle("active", isRec);
    btnRec.setAttribute("aria-selected", String(isRec));
  }
  if (btnTpl) {
    btnTpl.classList.toggle("active", !isRec);
    btnTpl.setAttribute("aria-selected", String(!isRec));
  }
  if (paneRec) {
    paneRec.hidden = !isRec;
    paneRec.classList.toggle("active", isRec);
  }
  if (paneTpl) {
    paneTpl.hidden = isRec;
    paneTpl.classList.toggle("active", !isRec);
  }
}

function getTemplateSvgIllustration(tplId) {
  switch (tplId) {
    case "investigacion":
      return `<svg viewBox="0 0 160 64" fill="none"><rect x="16" y="8" width="84" height="48" rx="5" stroke="currentColor" stroke-width="1.6" opacity=".85"/><line x1="26" y1="20" x2="68" y2="20" stroke="currentColor" stroke-width="2.2"/><line x1="26" y1="29" x2="88" y2="29" stroke="currentColor" stroke-width="1.4" opacity=".6"/><line x1="26" y1="36" x2="82" y2="36" stroke="currentColor" stroke-width="1.4" opacity=".6"/><rect x="108" y="12" width="36" height="18" rx="4" stroke="currentColor" stroke-width="1.5"/><rect x="108" y="36" width="36" height="18" rx="4" stroke="currentColor" stroke-width="1.5" opacity=".7"/><circle cx="91" cy="19" r="3" fill="currentColor"/></svg>`;
    case "informe":
      return `<svg viewBox="0 0 160 64" fill="none"><rect x="18" y="8" width="124" height="48" rx="5" stroke="currentColor" stroke-width="1.6"/><line x1="18" y1="22" x2="142" y2="22" stroke="currentColor" stroke-width="1.5"/><line x1="62" y1="22" x2="62" y2="56" stroke="currentColor" stroke-width="1.3" opacity=".6"/><line x1="104" y1="22" x2="104" y2="56" stroke="currentColor" stroke-width="1.3" opacity=".6"/><line x1="18" y1="38" x2="142" y2="38" stroke="currentColor" stroke-width="1.3" opacity=".6"/></svg>`;
    case "estudio":
      return `<svg viewBox="0 0 160 64" fill="none"><rect x="16" y="10" width="56" height="44" rx="5" stroke="currentColor" stroke-width="1.6"/><rect x="88" y="10" width="56" height="44" rx="5" stroke="currentColor" stroke-width="1.6" opacity=".8"/><path d="M72 32H88" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3 3"/><circle cx="32" cy="24" r="3" fill="currentColor"/><line x1="40" y1="24" x2="62" y2="24" stroke="currentColor" stroke-width="1.6"/><line x1="26" y1="36" x2="62" y2="36" stroke="currentColor" stroke-width="1.4" opacity=".65"/><line x1="98" y1="24" x2="134" y2="24" stroke="currentColor" stroke-width="1.6"/><line x1="98" y1="36" x2="128" y2="36" stroke="currentColor" stroke-width="1.4" opacity=".65"/></svg>`;
    case "novela":
      return `<svg viewBox="0 0 160 64" fill="none"><path d="M36 12H78C82 12 85 15 85 19V52C85 49 82 47 78 47H36V12Z" stroke="currentColor" stroke-width="1.6"/><path d="M124 12H82C78 12 75 15 75 19V52C75 49 78 47 82 47H124V12Z" stroke="currentColor" stroke-width="1.6" opacity=".85"/><line x1="45" y1="23" x2="72" y2="23" stroke="currentColor" stroke-width="1.5"/><line x1="45" y1="31" x2="72" y2="31" stroke="currentColor" stroke-width="1.3" opacity=".6"/><line x1="88" y1="23" x2="115" y2="23" stroke="currentColor" stroke-width="1.5"/><line x1="88" y1="31" x2="115" y2="31" stroke="currentColor" stroke-width="1.3" opacity=".6"/></svg>`;
    case "guion":
      return `<svg viewBox="0 0 160 64" fill="none"><rect x="24" y="8" width="112" height="48" rx="5" stroke="currentColor" stroke-width="1.6"/><line x1="58" y1="18" x2="102" y2="18" stroke="currentColor" stroke-width="2"/><line x1="42" y1="29" x2="118" y2="29" stroke="currentColor" stroke-width="1.4" opacity=".7"/><line x1="62" y1="40" x2="98" y2="40" stroke="currentColor" stroke-width="1.8"/><line x1="46" y1="48" x2="114" y2="48" stroke="currentColor" stroke-width="1.3" opacity=".6"/></svg>`;
    case "demo":
      return `<svg viewBox="0 0 160 64" fill="none"><rect x="20" y="10" width="76" height="44" rx="5" stroke="currentColor" stroke-width="1.6"/><rect x="104" y="14" width="36" height="15" rx="4" stroke="currentColor" stroke-width="1.5"/><rect x="104" y="35" width="36" height="15" rx="4" stroke="currentColor" stroke-width="1.5" opacity=".75"/><line x1="96" y1="22" x2="104" y2="22" stroke="currentColor" stroke-width="1.4"/><line x1="30" y1="22" x2="74" y2="22" stroke="currentColor" stroke-width="2"/><line x1="30" y1="32" x2="84" y2="32" stroke="currentColor" stroke-width="1.4" opacity=".65"/></svg>`;
    default:
      return `<svg viewBox="0 0 160 64" fill="none"><rect x="44" y="8" width="72" height="48" rx="5" stroke="currentColor" stroke-width="1.6"/><line x1="80" y1="22" x2="80" y2="42" stroke="currentColor" stroke-width="1.8"/><line x1="70" y1="32" x2="90" y2="32" stroke="currentColor" stroke-width="1.8"/></svg>`;
  }
}

function updateTemplateButtonsCta() {
  const titleInput = document.getElementById("home-new-title");
  const typed = titleInput ? titleInput.value.trim() : "";
  const shortTitle = typed.length > 22 ? typed.slice(0, 22) + "…" : typed;
  document.querySelectorAll("#home-templates-grid .tpl-cta").forEach((el) => {
    el.textContent = typed ? `+ Crear «${shortTitle}» →` : "+ Usar plantilla →";
  });
}

function renderHomeScreen() {
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  switchHomeTab(state.ui.homeActiveTab || "recent");

  const resumeLbl = document.getElementById("home-resume-label");
  if (resumeLbl) {
    const curTitle = (state.project.document.title || "Documento actual").trim();
    resumeLbl.textContent = `Continuar «${curTitle.length > 26 ? curTitle.slice(0, 26) + "…" : curTitle}»`;
  }

  const chkStartup = document.getElementById("home-chk-startup");
  if (chkStartup) {
    chkStartup.checked = state.config.show_home_on_startup !== false;
  }

  const recents = state.ui.recentProjects || [];
  const recBadge = document.getElementById("home-recent-count");
  if (recBadge) recBadge.textContent = String(recents.length);

  // Estadísticas globales de todos los proyectos recientes
  const totalWords = recents.reduce((acc, r) => acc + (Number(r.words) || 0), 0);
  const totalSheets = recents.reduce((acc, r) => acc + (Number(r.sheets_count) || 0), 0);
  const totalFichas = recents.reduce((acc, r) => acc + (Number(r.fichas_count) || 0), 0);

  const globalStatsEl = document.getElementById("home-global-stats");
  if (globalStatsEl) {
    globalStatsEl.innerHTML = `
      <span class="home-stat-pill"><b>${recents.length}</b> proyecto${recents.length === 1 ? "" : "s"}</span>
      <span class="home-stat-pill"><b>${totalWords.toLocaleString("es-AR")}</b> palabras totales</span>
      <span class="home-stat-pill"><b>${totalSheets}</b> secciones / cap.</span>
      <span class="home-stat-pill"><b>${totalFichas}</b> fichas y fuentes</span>
    `;
  }

  // Renderizar galería de plantillas con ilustraciones SVG limpias
  const tplGrid = document.getElementById("home-templates-grid");
  if (tplGrid) {
    tplGrid.innerHTML = "";
    const templatesList =
      Array.isArray(state.ui.projectTemplates) && state.ui.projectTemplates.length
        ? state.ui.projectTemplates
        : DEFAULT_TEMPLATES_CATALOG;

    templatesList.forEach((tpl) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tpl-card";
      btn.style.setProperty("--tpl-c", tpl.accent || "#6889B5");
      btn.innerHTML = `
        <div class="tpl-illustration">${getTemplateSvgIllustration(tpl.id)}</div>
        <div class="tpl-top">
          <div class="tpl-icon"><i class="ic" data-i="${tpl.icon || "filePlus"}"></i></div>
          <span class="tpl-badge">${tpl.badge || "Plantilla"}</span>
        </div>
        <div class="tpl-name">${tpl.name}</div>
        <div class="tpl-desc">${tpl.description}</div>
        <div class="tpl-foot">
          <span>${tpl.meta || ""}</span>
          <span class="tpl-cta">+ Usar plantilla →</span>
        </div>
      `;
      injectIcons(btn);
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        createProjectFromTemplate(tpl.id);
      });
      tplGrid.appendChild(btn);
    });
    updateTemplateButtonsCta();
  }

  // Renderizar tarjetas de Proyectos Recientes con miniatura de hoja y menú ⋯
  const recGrid = document.getElementById("home-recent-grid");
  if (!recGrid) return;
  recGrid.innerHTML = "";

  const q = (state.ui.homeSearch || "").trim().toLowerCase();
  const filtered = recents.filter((r) => {
    if (!q) return true;
    return (
      (r.title || "").toLowerCase().includes(q) ||
      (r.file_name || "").toLowerCase().includes(q) ||
      (r.excerpt || "").toLowerCase().includes(q)
    );
  });

  if (!filtered.length) {
    recGrid.innerHTML = `<div class="empty-hint" style="grid-column:1/-1;padding:28px;">No se encontraron proyectos recientes que coincidan con la búsqueda. Puedes cambiar a la pestaña «Crear Nuevo / Plantillas» o abrir un archivo desde tu PC.</div>`;
    return;
  }

  const maxWords = Math.max(500, ...filtered.map((r) => Number(r.words) || 0));

  filtered.forEach((rc) => {
    const card = document.createElement("div");
    card.className = `recent-card ${rc.is_current ? "is-current" : ""}`.trim();
    card.dataset.projectPath = rc.file_path;
    const words = Number(rc.words) || 0;
    const chars = Number(rc.chars) || 0;
    const pct = words > 0 ? Math.max(6, Math.min(100, Math.round((words / maxWords) * 100))) : 0;
    const pvLines = Array.isArray(rc.preview_lines) && rc.preview_lines.length
      ? rc.preview_lines.slice(0, 4)
      : [rc.excerpt || "Documento sin texto"];

    card.innerHTML = `
      <div class="rc-head">
        <div class="rc-title-wrap">
          <div class="rc-title" title="${escape(rc.title)}">
            ${rc.is_pinned ? `<span class="rc-pin-tag" title="Proyecto fijado"><i class="ic" data-i="pin"></i></span>` : ""}
            <span>${escape(rc.title)}</span>
          </div>
          <div class="rc-file" title="${escape(rc.file_path)}">${escape(rc.file_name)}</div>
        </div>
        ${rc.is_current ? `<span class="rc-active-badge">Activo</span>` : ""}
        <button type="button" class="rc-more-btn" title="Opciones del proyecto (Renombrar, Duplicar, Fijar, Eliminar)">
          <i class="ic" data-i="moreHorizontal"></i>
        </button>
      </div>

      <div class="rc-body-split">
        <div class="rc-page-preview" title="Vista previa en miniatura de la hoja">
          <div class="rc-pv-title"></div>
          ${pvLines.map((ln) => `<div class="rc-pv-line"></div>`).join("")}
        </div>
        <div class="rc-info-col">
          <div class="rc-words-box">
            <div class="rc-words-top">
              <div class="rc-words-num">${words.toLocaleString("es-AR")}<span>palabras</span></div>
              <div class="rc-chars">${chars.toLocaleString("es-AR")} caract.</div>
            </div>
            <div class="rc-progress" title="${words.toLocaleString("es-AR")} palabras">
              <div class="rc-progress-bar" style="width:${pct}%"></div>
            </div>
          </div>
          <div class="rc-excerpt"></div>
        </div>
      </div>

      <div class="rc-foot">
        <div class="rc-badges">
          <span title="Capítulos / secciones"><b>${rc.sheets_count || 1}</b> sec.</span>
          <span title="Fichas y fuentes en la Wiki"><b>${rc.fichas_count || 0}</b> fichas</span>
          <span title="Notas de capa ancladas"><b>${rc.notes_count || 0}</b> notas</span>
        </div>
        <span class="rc-time">${formatRelativeTime(rc.updated_at)}</span>
      </div>
    `;
    card.querySelector(".rc-excerpt").textContent = rc.excerpt || "Sin contenido escrito todavía.";
    const pvEls = card.querySelectorAll(".rc-pv-line");
    pvLines.forEach((ln, idx) => {
      if (pvEls[idx]) pvEls[idx].textContent = ln;
    });
    injectIcons(card);

    card.addEventListener("click", (e) => {
      if (e.target.closest(".rc-more-btn")) return;
      if (rc.is_current) {
        closeHomeScreen();
      } else {
        openRecentProject(rc.file_path);
      }
    });

    card.querySelector(".rc-more-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      openRecentCardMenu(rect.left, rect.bottom + 4, rc);
    });

    recGrid.appendChild(card);
  });
}

async function handleFileAction(action) {
  closeAllMenusAndPopovers();

  if (action === "home") {
    openHomeScreen(true);
    return;
  }

  if (action === "new") {
    await createProjectFromTemplate("blanco");
    return;
  }

  if (action === "open" || action === "import-word") {
    if (state.ui.creatingProject || leaveInFlight) return;
    state.ui.creatingProject = true;
    try {
      if (!await confirmPendingChanges()) return;
      const res = await apiPost(action === "import-word" ? "/api/file/import-word" : "/api/file/open", {});
      await applyOpenedOrImportedResult(res);
    } finally {
      state.ui.creatingProject = false;
    }
    return;
  }

  if (action === "save") {
    await commitProjectSave(true);
    return;
  }

  if (action === "save-as") {
    clearTimeout(saveTimer);
    if (saveInFlight) await saveInFlight;
    clearTimeout(saveTimer);
    const revision = projectRevision;
    const payload = buildProjectPayload();
    const res = await apiPost("/api/file/save-as", { payload });
    if (res && res.ok) {
      state.meta.filePath = res.file_path;
      state.meta.fileName = res.file_name;
      state.meta.dirty = revision !== projectRevision;
      setSaveStatus(state.meta.dirty ? "Sin guardar" : "Guardado", state.meta.dirty ? "dirty" : "");
      renderTopChrome();
      showToast(`Guardado como ${res.file_name}`);
    }
    return;
  }

  if (action === "backup") {
    const payload = buildProjectPayload();
    const res = await apiPost("/api/file/backup", { payload });
    if (res && res.ok) {
      showToast(`Copia creada: ${res.file_name}`);
    }
    return;
  }

  if (action.startsWith("export-")) {
    const fmt = action.replace("export-", "");
    await exportManuscript(fmt);
    return;
  }

  if (action === "quit") {
    await apiPost("/api/window/close", {});
  }
}

async function exportManuscript(fmt) {
  window.StrataPagination?.paginateNow?.();
  syncDOMPagesToState();
  const sheets = state.project.document.sheets || [];
  const combinedHtml = sheets
    .map((sh, sIdx) => {
      const pagesHtml = (window.StrataV8 ? window.StrataV8.exportPages(sh) : (sh.pages || []))
        .map((p, pIdx) => (pIdx > 0 ? `<div class="page-break"></div>${p}` : p))
        .join("\n");
      return `${sIdx > 0 ? '<div class="page-break"></div>' : ""}${pagesHtml}`;
    })
    .join("\n");

  showToast(`Exportando documento (${fmt.toUpperCase()})…`);
  const res = await apiPost("/api/file/export", {
    format: fmt,
    title: state.project.document.title || "Documento",
    base_html: window.StrataEditorial ? StrataEditorial.cleanExportHtml(combinedHtml) : combinedHtml,
    font_family: state.config.editor.font_family || "Georgia",
    font_size: state.config.editor.font_size || 16,
    line_height: state.config.editor.line_height || 1.75
    , page_layout: state.project.document.layout || {}
  });

  if (res && res.ok) {
    showToast(`Exportado: ${res.file_name}`);
  } else if (res && !res.cancelled) {
    showToast(`Error al exportar: ${res.error || "desconocido"}`);
  }
}

/* ==========================================================================
   7. SELECCIÓN DE TEXTO, MINI-BARRA FLOTANTE Y FORMATO ESTILO WORD 365
   ========================================================================== */
function isNodeInRichEditor(node) {
  if (!node) return false;
  const el = node.nodeType === 1 ? node : node.parentElement;
  return Boolean(el && el.closest(".rich-editor"));
}

function getActiveRichEditor() {
  if (lastCaretRange) {
    const el =
      lastCaretRange.startContainer.nodeType === 1
        ? lastCaretRange.startContainer
        : lastCaretRange.startContainer.parentElement;
    const ed = el && el.closest(".rich-editor");
    if (ed?.isConnected && !ed.closest("[hidden]")) return ed;
  }
  return document.querySelector(`.page-editor[data-page-index="${state.ui.activePageIndex}"]`) ||
         document.querySelector(".page-editor");
}

function ensureParagraphIds(editorEl) {
  if (!editorEl) return;
  editorEl.querySelectorAll("p, h1, h2, h3, blockquote, li").forEach((block) => {
    if (!block.dataset.pid) {
      block.dataset.pid = uid("p");
    }
  });
}

function captureSelectionAndSyncToolbar(showMini = false) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!isNodeInRichEditor(range.commonAncestorContainer)) return;

  lastCaretRange = range.cloneRange();
  if (!range.collapsed && range.toString().length > 0) {
    savedSelectionRange = range.cloneRange();
    if (showMini && state.config.autoformat.mini_toolbar) {
      positionAndShowMiniToolbar(range);
    }
  } else {
    savedSelectionRange = null;
    hideMiniToolbar();
  }

  updateToolbarActiveStates(range);
}

function positionAndShowMiniToolbar(range) {
  const bar = document.getElementById("mini-toolbar");
  if (!bar) return;
  const rect = range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return;

  bar.classList.add("open");
  bar.setAttribute("aria-hidden", "false");

  const bw = bar.offsetWidth || 320;
  const bh = bar.offsetHeight || 68;
  let left = rect.left + rect.width / 2 - bw / 2;
  left = Math.max(12, Math.min(window.innerWidth - bw - 12, left));

  let top = rect.top - bh - 10;
  if (top < 50) {
    top = rect.bottom + 10;
  }

  bar.style.left = `${Math.round(left)}px`;
  bar.style.top = `${Math.round(top)}px`;
}

function hideMiniToolbar() {
  const bar = document.getElementById("mini-toolbar");
  if (!bar) return;
  bar.classList.remove("open");
  bar.setAttribute("aria-hidden", "true");
}

function restoreSelection(preferNonCollapsed = true) {
  const sel = window.getSelection();
  if (!sel) return false;
  const target = preferNonCollapsed && savedSelectionRange ? savedSelectionRange : lastCaretRange;
  if (target) {
    try {
      if (!target.startContainer.isConnected || !isNodeInRichEditor(target.startContainer)) return false;
      const el = target.startContainer.nodeType === 1 ? target.startContainer : target.startContainer.parentElement;
      el.closest(".rich-editor").focus({ preventScroll: true });
      sel.removeAllRanges();
      sel.addRange(target);
      return true;
    } catch (_e) {
      return false;
    }
  }
  return false;
}

function updateToolbarActiveStates(range) {
  let node = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
  if (!range.collapsed && range.startContainer.nodeType === 1) {
    const candidate = range.startContainer.childNodes[range.startOffset];
    if (candidate) {
      if (candidate.nodeType === 1) {
        const walker = document.createTreeWalker(candidate, NodeFilter.SHOW_TEXT);
        const firstTxt = walker.nextNode();
        node = (firstTxt && firstTxt.parentElement) || candidate;
      } else if (candidate.parentElement) {
        node = candidate.parentElement;
      }
    }
  }
  if (!node) return;

  // Estados booleanos (bold, italic, etc.)
  document.querySelectorAll("[data-state]").forEach((btn) => {
    const cmd = btn.dataset.state;
    let active = false;
    try {
      active = document.queryCommandState(cmd);
    } catch (_e) {}
    btn.classList.toggle("on", active);
  });

  // Estilo de bloque (p, h1, h2, h3)
  const blockEl = node.closest("h1, h2, h3, blockquote, p");
  const tag = blockEl ? blockEl.tagName.toLowerCase() : "p";
  document.querySelectorAll(".style-chip[data-block]").forEach((chip) => {
    chip.classList.toggle("on", chip.dataset.block === tag);
  });

  // Fuente y tamaño computados del nodo bajo el cursor
  const comp = window.getComputedStyle(node);
  setFontControls(comp.fontFamily.split(",")[0].replace(/["']/g, "").trim());
  const px = parseFloat(comp.fontSize) || state.config.editor.font_size || 16;
  const pt = Math.round((px * 0.75) * 2) / 2;

  const rbSize = document.getElementById("rb-size");
  const mtSize = document.getElementById("mt-size");
  if (rbSize && document.activeElement !== rbSize) rbSize.value = String(pt);
  if (mtSize && document.activeElement !== mtSize) mtSize.value = String(pt);
}

function parseUserFontSize(rawVal) {
  const s = String(rawVal || "").trim().toLowerCase().replace(",", ".");
  if (!s) return null;
  if (s.endsWith("x")) {
    const mult = parseFloat(s.slice(0, -1));
    if (isNaN(mult) || mult <= 0) return null;
    const basePt = (state.config.editor.font_size || 16) * 0.75;
    return Math.max(6, Math.min(140, Math.round(basePt * mult * 10) / 10));
  }
  const num = parseFloat(s.replace(/pt|px/g, ""));
  if (isNaN(num) || num <= 0) return null;
  return Math.max(6, Math.min(140, Math.round(num * 10) / 10));
}

const _BLOCK_SELECTOR = "p, h1, h2, h3, h4, blockquote, pre, li, td, th";

function _isSkippedFormattingNode(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  if (!el) return true;
  if (el.closest('[contenteditable="false"], .footnotes-section')) return true;
  const ann = el.closest(".strata-layer-annotation");
  if (ann && ann.dataset.layerKind !== "evidence") return true;
  return false;
}

function _normalizeLegacyFontTags(editor) {
  editor.querySelectorAll("font").forEach((fontEl) => {
    const span = document.createElement("span");
    if (fontEl.getAttribute("style")) span.setAttribute("style", fontEl.getAttribute("style"));
    if (fontEl.color) span.style.color = fontEl.color;
    if (fontEl.face) span.style.fontFamily = fontEl.face;
    span.append(...fontEl.childNodes);
    fontEl.replaceWith(span);
  });
}

function _mergeAdjacentStyledSpans(rootEl) {
  if (!rootEl) return;
  rootEl.querySelectorAll("span").forEach((sp) => {
    if (!sp.isConnected) return;
    if (sp.attributes.length === 0) {
      sp.replaceWith(...sp.childNodes);
      return;
    }
    if (sp.attributes.length === 1 && sp.hasAttribute("style")) {
      const styleText = sp.getAttribute("style").trim();
      if (!styleText) {
        sp.replaceWith(...sp.childNodes);
        return;
      }
      let next = sp.nextSibling;
      while (
        next &&
        next.nodeType === 1 &&
        next.tagName === "SPAN" &&
        next.attributes.length === 1 &&
        (next.getAttribute("style") || "").trim() === styleText
      ) {
        const after = next.nextSibling;
        sp.append(...next.childNodes);
        next.remove();
        next = after;
      }
    }
  });
}

function applyInlineStyleToRange(cssProp, cssValue, opts = {}) {
  if (!savedSelectionRange || savedSelectionRange.collapsed) return false;
  if (!restoreSelection(true)) return false;
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return false;

  const editor = getActiveRichEditor();
  if (!editor) return false;

  const rawRange = sel.getRangeAt(0);
  if (!editor.contains(rawRange.commonAncestorContainer)) return false;

  _normalizeLegacyFontTags(editor);

  // Partir nodos de texto en los extremos exactos del Range seleccionado
  let { startContainer, startOffset, endContainer, endOffset } = rawRange;
  if (startContainer.nodeType === Node.TEXT_NODE) {
    if (startContainer === endContainer) {
      if (endOffset < startContainer.length) {
        startContainer.splitText(endOffset);
      }
      if (startOffset > 0) {
        startContainer = startContainer.splitText(startOffset);
      }
      endContainer = startContainer;
      startOffset = 0;
      endOffset = startContainer.length;
    } else {
      if (endContainer.nodeType === Node.TEXT_NODE && endOffset > 0 && endOffset < endContainer.length) {
        endContainer.splitText(endOffset);
      }
      if (startOffset > 0 && startOffset < startContainer.length) {
        startContainer = startContainer.splitText(startOffset);
        startOffset = 0;
      }
    }
  } else if (endContainer.nodeType === Node.TEXT_NODE && endOffset > 0 && endOffset < endContainer.length) {
    endContainer.splitText(endOffset);
  }

  const workRange = document.createRange();
  if (startContainer.nodeType === Node.TEXT_NODE && startOffset === startContainer.length) {
    workRange.setStartAfter(startContainer);
  } else {
    workRange.setStart(startContainer, startOffset);
  }
  if (endContainer.nodeType === Node.TEXT_NODE && endOffset === 0) {
    workRange.setEndBefore(endContainer);
  } else {
    workRange.setEnd(endContainer, endOffset);
  }

  // Recolectar todos los nodos de texto dentro de la selección (incluyendo espacios y cursivas)
  const selectedTextNodes = [];
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let tn;
  while ((tn = walker.nextNode())) {
    if (!tn.nodeValue || tn.nodeValue.length === 0) continue;
    if (_isSkippedFormattingNode(tn)) continue;
    try {
      if (workRange.comparePoint(tn, 0) >= 0 && workRange.comparePoint(tn, tn.length) <= 0) {
        selectedTextNodes.push(tn);
      }
    } catch (_e) {}
  }

  if (selectedTextNodes.length === 0) return false;
  const selectedSet = new Set(selectedTextNodes);

  // Limpiar estilos inline heredados en elementos inline que envuelven los nodos seleccionados
  const inlineAncestors = new Set();
  selectedTextNodes.forEach((node) => {
    let cur = node.parentElement;
    const stopBlock = node.parentElement?.closest(_BLOCK_SELECTOR) || editor;
    while (cur && cur !== stopBlock && cur !== editor) {
      if (cur.style && cur.style.getPropertyValue(cssProp)) {
        inlineAncestors.add(cur);
      }
      cur = cur.parentElement;
    }
  });

  inlineAncestors.forEach((anc) => {
    const prevVal = anc.style.getPropertyValue(cssProp);
    if (!prevVal) return;
    // Preservar prevVal en los nodos de texto hermanos NO seleccionados dentro de anc
    const subWalker = document.createTreeWalker(anc, NodeFilter.SHOW_TEXT);
    const unselectedInside = [];
    let subNode;
    while ((subNode = subWalker.nextNode())) {
      if (subNode.nodeValue && subNode.nodeValue.length > 0 && !selectedSet.has(subNode) && !_isSkippedFormattingNode(subNode)) {
        unselectedInside.push(subNode);
      }
    }
    unselectedInside.forEach((uNode) => {
      const pEl = uNode.parentElement;
      if (pEl && pEl !== anc && pEl.style && pEl.style.getPropertyValue(cssProp)) return;
      const keepSpan = document.createElement("span");
      keepSpan.style.setProperty(cssProp, prevVal);
      uNode.parentNode.insertBefore(keepSpan, uNode);
      keepSpan.appendChild(uNode);
    });
    anc.style.removeProperty(cssProp);
    if (anc.getAttribute("style") !== null && anc.getAttribute("style").trim() === "") {
      anc.removeAttribute("style");
    }
  });

  // Agrupar por bloque para evitar crear decenas de <span> si todo el bloque fue seleccionado
  const nodesByBlock = new Map();
  selectedTextNodes.forEach((node) => {
    const blk = node.parentElement?.closest(_BLOCK_SELECTOR) || editor;
    if (!nodesByBlock.has(blk)) nodesByBlock.set(blk, []);
    nodesByBlock.get(blk).push(node);
  });

  const touchedRoots = new Set();
  nodesByBlock.forEach((nodesInBlk, blk) => {
    let allBlockSelected = false;
    if (blk !== editor) {
      const blkWalker = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT);
      allBlockSelected = true;
      let bNode;
      while ((bNode = blkWalker.nextNode())) {
        if (!bNode.nodeValue || bNode.nodeValue.length === 0 || _isSkippedFormattingNode(bNode)) continue;
        if (!selectedSet.has(bNode)) {
          allBlockSelected = false;
          break;
        }
      }
    }

    if (allBlockSelected && blk !== editor) {
      let targetBlk = blk;
      // Si un párrafo largo pegado por accidente dentro de H1/H2/H3 se pasa a cuerpo (<= 15pt), convertir a <p>
      if (
        cssProp === "font-size" &&
        opts.pt &&
        opts.pt <= 15 &&
        blk.matches("h1, h2, h3") &&
        blk.textContent.trim().length > 90
      ) {
        const p = document.createElement("p");
        p.dataset.pid = blk.dataset.pid || uid("p");
        if (blk.getAttribute("style")) p.setAttribute("style", blk.getAttribute("style"));
        p.append(...blk.childNodes);
        blk.replaceWith(p);
        targetBlk = p;
      }
      targetBlk.style.setProperty(cssProp, cssValue);
      touchedRoots.add(targetBlk);
    } else {
      nodesInBlk.forEach((tNode) => {
        const parent = tNode.parentElement;
        if (
          parent &&
          parent.tagName === "SPAN" &&
          parent.childNodes.length === 1 &&
          !parent.className &&
          ![...parent.attributes].some((a) => a.name !== "style")
        ) {
          parent.style.setProperty(cssProp, cssValue);
        } else {
          const wrapper = document.createElement("span");
          wrapper.style.setProperty(cssProp, cssValue);
          tNode.parentNode.insertBefore(wrapper, tNode);
          wrapper.appendChild(tNode);
        }
      });
      touchedRoots.add(blk);
    }
  });

  touchedRoots.forEach((r) => _mergeAdjacentStyledSpans(r));

  const firstNode = selectedTextNodes[0];
  const lastNode = selectedTextNodes[selectedTextNodes.length - 1];
  if (firstNode.isConnected && lastNode.isConnected) {
    const newRange = document.createRange();
    newRange.setStart(firstNode, 0);
    newRange.setEnd(lastNode, lastNode.length);
    sel.removeAllRanges();
    sel.addRange(newRange);
    savedSelectionRange = newRange.cloneRange();
    lastCaretRange = newRange.cloneRange();
    updateToolbarActiveStates(newRange);
  }

  syncDOMPagesToState();
  updateStatusBar();
  renderMarginNotes();
  scheduleProjectSave();
  return true;
}

function applyFontSizeToSelection(rawInput) {
  const pt = parseUserFontSize(rawInput);
  if (!pt) return;

  const rbSize = document.getElementById("rb-size");
  const mtSize = document.getElementById("mt-size");
  if (rbSize) {
    rbSize.value = String(pt);
    delete rbSize.dataset.edited;
  }
  if (mtSize) {
    mtSize.value = String(pt);
    delete mtSize.dataset.edited;
  }

  if (applyInlineStyleToRange("font-size", `${pt}pt`, { pt })) {
    getActiveRichEditor()?.focus({ preventScroll: true });
    return;
  }

  // Si no hay selección activa, cambia el tamaño base del documento
  state.config.editor.font_size = Math.round(pt / 0.75);
  applyEditorTypographyVars();
  scheduleConfigSave();
  restoreSelection(true);
}

function stepFontSize(deltaPt) {
  const rbSize = document.getElementById("rb-size");
  const curPt = parseUserFontSize(rbSize ? rbSize.value : 12) || 12;
  const nextPt = Math.max(6, Math.min(120, curPt + deltaPt));
  applyFontSizeToSelection(nextPt);
}

function applyFontFamilyToSelection(fontFamily) {
  if (!fontFamily) return;
  setFontControls(fontFamily);
  const setFontEl = document.getElementById("set-font");
  if (setFontEl) setFontEl.value = fontFamily;

  const cssFamily = fontFamily.includes(" ") ? `"${fontFamily}"` : fontFamily;
  if (applyInlineStyleToRange("font-family", cssFamily)) {
    getActiveRichEditor()?.focus({ preventScroll: true });
    return;
  }

  state.config.editor.font_family = fontFamily;
  state.config.editor.custom_font = true;
  applyEditorTypographyVars();
  scheduleConfigSave();
  if (restoreSelection(true)) {
    try {
      document.execCommand("styleWithCSS", false, true);
      document.execCommand("fontName", false, fontFamily);
    } catch (_e) {}
  }
}

function applyColorToSelection(mode, colorValue) {
  restoreSelection(true);
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;

  document.execCommand("styleWithCSS", false, true);
  if (mode === "fore") {
    state.ui.foreColor = colorValue || "inherit";
    document.querySelectorAll('[data-colorbar="fore"]').forEach((b) => b.style.setProperty("--bar", colorValue || "var(--text)"));
    if (colorValue) {
      document.execCommand("foreColor", false, colorValue);
    } else {
      document.execCommand("removeFormat", false, null);
    }
  } else {
    state.ui.backColor = colorValue || "transparent";
    document.querySelectorAll('[data-colorbar="back"]').forEach((b) => b.style.setProperty("--bar", colorValue || "transparent"));
    document.execCommand("hiliteColor", false, colorValue || "transparent");
  }

  if (sel.rangeCount > 0 && !sel.isCollapsed) {
    savedSelectionRange = sel.getRangeAt(0).cloneRange();
  }
  scheduleProjectSave();
}

function executeRibbonCommand(cmd, val = null, triggerBtn = null) {
  if (cmd === "pick-fore") {
    openColorPalette("fore", triggerBtn);
    return;
  }
  if (cmd === "pick-back") {
    openColorPalette("back", triggerBtn);
    return;
  }
  if (cmd === "grow") {
    stepFontSize(1);
    return;
  }
  if (cmd === "shrink") {
    stepFontSize(-1);
    return;
  }
  if (cmd === "image") {
    pickAndInsertImage();
    return;
  }
  if (cmd === "table") {
    openTableModal();
    return;
  }
  if (cmd === "citation") {
    openCitationModal();
    return;
  }
  if (cmd === "scene") {
    insertSceneDivider();
    return;
  }
  if (cmd === "new-page") {
    addNewA4Page(state.ui.activePageIndex);
    return;
  }
  if (cmd === "note") {
    createMarginNoteAtSelection();
    return;
  }
  if (cmd === "zoom-in") {
    changeZoom(15);
    return;
  }
  if (cmd === "zoom-out") {
    changeZoom(-15);
    return;
  }
  if (cmd === "paste" || cmd === "paste-plain") {
    restoreSelection(true);
    const ed = getActiveRichEditor();
    navigator.clipboard.readText().then((txt) => {
      if (!txt || !ed) return;
      ed.focus({ preventScroll: true });
      restoreSelection(true);
      insertPlainTextCleanly(ed, txt);
    }).catch(() => {
      if (cmd === "paste") document.execCommand("paste");
    });
    return;
  }
  if (cmd === "cut" || cmd === "copy") {
    restoreSelection(true);
    document.execCommand(cmd);
    return;
  }

  restoreSelection(true);
  const ed = getActiveRichEditor();
  if (ed && document.activeElement !== ed) ed.focus();

  if (cmd === "block") {
    const tag = val || "p";
    document.execCommand("formatBlock", false, `<${tag}>`);
  } else {
    document.execCommand(cmd, false, val);
  }

  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0) {
    lastCaretRange = sel.getRangeAt(0).cloneRange();
    if (!lastCaretRange.collapsed) savedSelectionRange = lastCaretRange.cloneRange();
    updateToolbarActiveStates(lastCaretRange);
  }
  scheduleProjectSave();
}

function insertSceneDivider() {
  restoreSelection(false);
  const ed = getActiveRichEditor();
  if (!ed) return;
  if (document.activeElement !== ed) ed.focus();
  document.execCommand("insertHTML", false, `<hr class="scene-divider"><p data-pid="${uid("p")}"><br></p>`);
  ensureParagraphIds(ed);
  scheduleProjectSave();
}

/* ==========================================================================
   8. AUTO-FORMATO DE ESCRITOR ESTILO WORD (CONFIGURABLE EN AJUSTES)
   ========================================================================== */
function handleEditorKeyDown(e, editorEl) {
  // Enter sobre línea con --- o *** -> Separador de escena automático
  if (e.key === "Enter" && !e.shiftKey && state.config.autoformat.scene_divider) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
      const node = sel.anchorNode;
      const block = (node.nodeType === 1 ? node : node.parentElement)?.closest("p, div");
      if (block && editorEl.contains(block)) {
        const txt = (block.textContent || "").trim();
        if (txt === "---" || txt === "***" || txt === "* * *") {
          e.preventDefault();
          const hr = document.createElement("hr");
          hr.className = "scene-divider";
          const nextP = document.createElement("p");
          nextP.dataset.pid = uid("p");
          nextP.innerHTML = "<br>";
          block.replaceWith(hr, nextP);

          const r = document.createRange();
          r.setStart(nextP, 0);
          r.collapse(true);
          sel.removeAllRanges();
          sel.addRange(r);
          lastCaretRange = r.cloneRange();
          scheduleProjectSave();
          return;
        }
      }
    }
  }
}

function applyLiveAutoFormat(editorEl) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return;
  const node = sel.anchorNode;
  if (!node || node.nodeType !== Node.TEXT_NODE) return;

  const offset = sel.anchorOffset;
  const text = node.nodeValue || "";

  // 1) "--" -> "—" (Raya de diálogo literario)
  if (state.config.autoformat.em_dash && offset >= 2 && text.slice(offset - 2, offset) === "--") {
    // No convertir si el usuario está escribiendo "---" al inicio del párrafo para un separador
    const before = text.slice(0, offset - 2);
    if (before.trim() !== "-" && text.slice(0, offset) !== "---") {
      node.nodeValue = text.slice(0, offset - 2) + "—" + text.slice(offset);
      const r = document.createRange();
      r.setStart(node, offset - 1);
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
      return;
    }
  }

  // 2) "- " al inicio del párrafo -> Diálogo literario ("—") o Lista con viñetas
  const block = node.parentElement?.closest("p, div");
  if (block && editorEl.contains(block) && node === block.firstChild) {
    if (offset === 2 && (text.startsWith("- ") || text.startsWith("-\u00A0"))) {
      const mode = state.config.autoformat.dash_start || "dialogue";
      if (mode === "dialogue") {
        node.nodeValue = "—" + text.slice(2);
        const r = document.createRange();
        r.setStart(node, 1);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        return;
      } else if (mode === "list") {
        node.nodeValue = text.slice(2);
        document.execCommand("insertUnorderedList");
        return;
      }
    }

    // 3) "1. " al inicio del párrafo -> Lista numerada automática
    if (state.config.autoformat.auto_numbered && offset === 3 && /^1\.\s/.test(text)) {
      node.nodeValue = text.slice(3);
      document.execCommand("insertOrderedList");
    }
  }
}

/* ==========================================================================
   9. RESALTADO DE FICHAS DE WIKI Y TARJETA HOVER (POPOVER)
   ========================================================================== */
function buildFichaMatcher() {
  const valid = (state.project.fichas || [])
    .filter((f) => f.name && f.name.trim().length > 0)
    .sort((a, b) => b.name.length - a.name.length);
  if (!valid.length) return null;

  const mapByLower = new Map();
  valid.forEach((f) => mapByLower.set(f.name.trim().toLowerCase(), f));
  const pattern = valid.map((f) => escapeRegExp(f.name.trim())).join("|");
  const regex = new RegExp(`(?<![\\p{L}\\p{N}_])(${pattern})(?![\\p{L}\\p{N}_])`, "giu");
  return { regex, mapByLower };
}

function syncFichaHighlights(containerEl, isLiveTyping = false) {
  if (!containerEl) return;
  const sel = window.getSelection();
  if (isLiveTyping && sel && !sel.isCollapsed) return;

  const matcher = buildFichaMatcher();
  const focusNode = sel && sel.rangeCount > 0 ? sel.focusNode : null;
  const focusOffset = sel && sel.rangeCount > 0 ? sel.focusOffset : 0;

  containerEl.querySelectorAll("span.ficha-ref").forEach((span) => {
    const cur = (span.textContent || "").trim().toLowerCase();
    const matched = matcher ? matcher.mapByLower.get(cur) : null;
    if (!matched || span.textContent.toLowerCase() !== matched.name.trim().toLowerCase()) {
      const hasCaret = span.contains(focusNode);
      const tn = document.createTextNode(span.textContent);
      span.replaceWith(tn);
      if (hasCaret && sel) {
        const r = document.createRange();
        r.setStart(tn, Math.min(tn.length, focusOffset));
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    } else {
      span.dataset.fichaId = matched.id;
      span.style.setProperty("--ficha-color", matched.color || "#6889B5");
    }
  });

  if (!matcher) return;
  const { regex, mapByLower } = matcher;

  const walker = document.createTreeWalker(containerEl, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (
        n.parentElement &&
        n.parentElement.closest("span.ficha-ref, sup.footnote-ref, .footnotes-section")
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);

  nodes.forEach((textNode) => {
    const text = textNode.nodeValue;
    if (!text || !text.trim()) return;
    regex.lastIndex = 0;
    const matches = [...text.matchAll(regex)];
    if (!matches.length) return;

    const isFocused = sel && sel.focusNode === textNode;
    const curOffset = isFocused ? sel.focusOffset : null;
    if (isLiveTyping && isFocused) {
      const touching = matches.some((m) => curOffset >= m.index && curOffset <= m.index + m[0].length);
      if (touching) return;
    }

    const frag = document.createDocumentFragment();
    let lastIdx = 0;
    let restored = null;

    matches.forEach((m) => {
      const matchText = m[0];
      const startIdx = m.index;
      if (startIdx > lastIdx) {
        const pre = document.createTextNode(text.slice(lastIdx, startIdx));
        frag.appendChild(pre);
        if (curOffset !== null && curOffset >= lastIdx && curOffset <= startIdx) {
          restored = { node: pre, offset: curOffset - lastIdx };
        }
      }
      const ficha = mapByLower.get(matchText.toLowerCase());
      if (ficha) {
        const span = document.createElement("span");
        span.className = "ficha-ref";
        span.spellcheck = false;
        span.dataset.fichaId = ficha.id;
        span.style.setProperty("--ficha-color", ficha.color || "#6889B5");
        const inner = document.createTextNode(matchText);
        span.appendChild(inner);
        frag.appendChild(span);
        if (curOffset !== null && curOffset > startIdx && curOffset <= startIdx + matchText.length) {
          restored = { node: inner, offset: curOffset - startIdx };
        }
      }
      lastIdx = startIdx + matchText.length;
    });

    if (lastIdx < text.length) {
      const post = document.createTextNode(text.slice(lastIdx));
      frag.appendChild(post);
      if (curOffset !== null && curOffset >= lastIdx) {
        restored = { node: post, offset: curOffset - lastIdx };
      }
    }

    textNode.replaceWith(frag);
    if (restored && sel) {
      const r = document.createRange();
      r.setStart(restored.node, Math.min(restored.node.length, restored.offset));
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    }
  });
}

function syncXRayHighlights(containerEl, isLiveTyping = false) {
  if (!containerEl) return;
  const sel = window.getSelection();
  if (isLiveTyping && sel && !sel.isCollapsed) return;

  const focusNode = sel && sel.rangeCount > 0 ? sel.focusNode : null;
  const focusOffset = sel && sel.rangeCount > 0 ? sel.focusOffset : 0;

  // 1) Limpiar marcas previas de Rayos X preservando cursor si aplica
  containerEl.querySelectorAll("span.xray-repeat").forEach((sp) => {
    const hasCaret = sp.contains(focusNode);
    const tn = document.createTextNode(sp.textContent);
    sp.replaceWith(tn);
    if (hasCaret && sel) {
      const r = document.createRange();
      r.setStart(tn, Math.min(tn.length, focusOffset));
      r.collapse(true);
      sel.removeAllRanges();
      sel.addRange(r);
    }
  });
  containerEl.querySelectorAll(".xray-dialogue").forEach((el) => el.classList.remove("xray-dialogue"));

  if (!state.config.xray_mode) return;

  // 2) Analizar cada bloque (párrafo) para diálogos y palabras largas (>= 5 letras) repetidas >= 3 veces
  containerEl.querySelectorAll("p, blockquote, li").forEach((block) => {
    if (block.closest(".footnotes-section")) return;
    const rawText = (block.textContent || "").trim();
    if (!rawText) return;

    if (/^(—|–|-\s|«|")/.test(rawText) || rawText.includes("—")) {
      block.classList.add("xray-dialogue");
    }

    const words = rawText.toLowerCase().match(/[\p{L}]{5,}/gu) || [];
    if (words.length < 3) return;

    const counts = new Map();
    words.forEach((w) => counts.set(w, (counts.get(w) || 0) + 1));
    const repeated = [...counts.entries()].filter(([, c]) => c >= 3).map(([w]) => w);
    if (!repeated.length) return;

    const pattern = repeated.sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");
    const rx = new RegExp(`(?<![\\p{L}\\p{N}_])(${pattern})(?![\\p{L}\\p{N}_])`, "giu");

    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (
          n.parentElement &&
          n.parentElement.closest("span.xray-repeat, span.ficha-ref, sup.footnote-ref, .footnotes-section")
        ) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const tNodes = [];
    let tn;
    while ((tn = walker.nextNode())) tNodes.push(tn);

    tNodes.forEach((tNode) => {
      const val = tNode.nodeValue;
      if (!val || !val.trim()) return;
      rx.lastIndex = 0;
      const matches = [...val.matchAll(rx)];
      if (!matches.length) return;

      const isFocused = sel && sel.focusNode === tNode;
      const curOff = isFocused ? sel.focusOffset : null;
      if (isLiveTyping && isFocused) {
        const touching = matches.some((m) => curOff >= m.index && curOff <= m.index + m[0].length);
        if (touching) return;
      }

      const frag = document.createDocumentFragment();
      let lastIdx = 0;
      let restored = null;

      matches.forEach((m) => {
        const mText = m[0];
        const sIdx = m.index;
        if (sIdx > lastIdx) {
          const pre = document.createTextNode(val.slice(lastIdx, sIdx));
          frag.appendChild(pre);
          if (curOff !== null && curOff >= lastIdx && curOff <= sIdx) {
            restored = { node: pre, offset: curOff - lastIdx };
          }
        }
        const totalRep = counts.get(mText.toLowerCase()) || 3;
        const sp = document.createElement("span");
        sp.className = "xray-repeat";
        sp.title = `Eco léxico: «${mText}» aparece ${totalRep} veces en este párrafo`;
        const inner = document.createTextNode(mText);
        sp.appendChild(inner);
        frag.appendChild(sp);
        if (curOff !== null && curOff > sIdx && curOff <= sIdx + mText.length) {
          restored = { node: inner, offset: curOff - sIdx };
        }
        lastIdx = sIdx + mText.length;
      });

      if (lastIdx < val.length) {
        const post = document.createTextNode(val.slice(lastIdx));
        frag.appendChild(post);
        if (curOff !== null && curOff >= lastIdx) {
          restored = { node: post, offset: curOff - lastIdx };
        }
      }

      tNode.replaceWith(frag);
      if (restored && sel) {
        const r = document.createRange();
        r.setStart(restored.node, Math.min(restored.node.length, restored.offset));
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
    });
  });
}

function setupFichaHoverCard() {
  const card = document.getElementById("ficha-card");
  if (!card) return;
  let currentFichaId = null, anchor = null, openTimer = null, closeTimer = null;
  const cancelOpen = () => { clearTimeout(openTimer); openTimer = null; };
  const cancelClose = () => { clearTimeout(closeTimer); closeTimer = null; };
  const close = () => {
    cancelOpen(); cancelClose(); anchor = null; currentFichaId = null;
    card.classList.remove("open"); card.setAttribute("aria-hidden", "true");
  };
  const deferClose = () => {
    cancelOpen();
    // No reiniciar el plazo al cruzar otros elementos: el cierre tiene un límite real.
    if (closeTimer === null) closeTimer = setTimeout(close, 120);
  };
  card.setAttribute("aria-hidden", "true");
  card.addEventListener("mouseenter", cancelClose);
  card.addEventListener("mouseleave", deferClose);
  document.addEventListener("mouseout", (e) => {
    const ref = e.target.closest("span.ficha-ref, .wiki-mention");
    if (ref && !ref.contains(e.relatedTarget)) {
      if (card.contains(e.relatedTarget)) { cancelOpen(); cancelClose(); }
      else deferClose();
    }
  });

  document.addEventListener("mouseover", (e) => {
    const ref = e.target.closest("span.ficha-ref, .wiki-mention");
    if (ref) {
      if (e.buttons) { close(); return; }
      cancelClose();
      if (anchor === ref) return;
      cancelOpen(); anchor = ref;
      openTimer = setTimeout(() => {
      openTimer = null;
      if (!ref.isConnected || anchor !== ref) { close(); return; }
      const selection = getSelection();
      if (selection && !selection.isCollapsed) { close(); return; }
      const ficha = state.project.fichas.find((f) => f.id === ref.dataset.fichaId);
      if (!ficha) { close(); return; }
      currentFichaId = ficha.id;

      document.getElementById("fc-name").textContent = ficha.name;
      const catEl = document.getElementById("fc-cat");
      catEl.textContent = ficha.category || "General";
      catEl.style.setProperty("--pill-color", ficha.color || "#6889B5");
      document.getElementById("fc-desc").textContent = ficha.description || "Sin descripción.";
      const mentions = countFichaMentions(ficha.name);
      document.getElementById("fc-mentions").textContent = `${mentions} mención${mentions === 1 ? "" : "es"} en esta sección`;

      // Avatar en popover
      const avatarWrap = document.getElementById("fc-avatar-wrap");
      const avatarImg = document.getElementById("fc-avatar-img");
      if (avatarWrap && avatarImg) {
        if (ficha.image) {
          avatarImg.src = ficha.image;
          avatarWrap.hidden = false;
        } else {
          avatarImg.src = "";
          avatarWrap.hidden = true;
        }
      }

      // Propiedades estructuradas en popover
      const propsWrap = document.getElementById("fc-props");
      if (propsWrap) {
        const props = visibleFichaProps(ficha);
        if (props.length) {
          propsWrap.hidden = false;
          propsWrap.innerHTML = props
            .map(
              (p) =>
                `<div class="fc-prop-row"><span class="fc-prop-k"></span><span class="fc-prop-v"></span></div>`
            )
            .join("");
          const rows = propsWrap.querySelectorAll(".fc-prop-row");
          props.forEach((p, idx) => {
            if (rows[idx]) {
              rows[idx].querySelector(".fc-prop-k").textContent = `${String(p.key || "Dato").replace(/[:：\s]+$/, "").trim()}:`;
              rows[idx].querySelector(".fc-prop-v").textContent = p.value || "";
            }
          });
        } else {
          propsWrap.hidden = true;
          propsWrap.innerHTML = "";
        }
      }

      const rect = ref.getBoundingClientRect();
      card.classList.add("open");
      card.setAttribute("aria-hidden", "false");
      const cardH = card.offsetHeight || 210;
      const left = Math.max(12, Math.min(window.innerWidth - card.offsetWidth - 12, rect.left));
      const top = rect.bottom + 8 + cardH > window.innerHeight ? rect.top - cardH - 8 : rect.bottom + 8;
      card.style.left = `${Math.round(left)}px`;
      card.style.top = `${Math.round(Math.max(48, top))}px`;
      }, 160);
    } else if (!e.target.closest("#ficha-card")) {
      if (anchor || card.classList.contains("open")) deferClose();
    }
  });
  document.addEventListener("pointerdown", e => { if (!card.contains(e.target)) close(); }, true);
  document.addEventListener("keydown", e => { if (e.key === "Escape" || !card.contains(e.target)) close(); }, true);
  document.addEventListener("scroll", e => { if (!card.contains(e.target)) close(); }, true);
  document.documentElement.addEventListener("mouseleave", close);
  document.addEventListener("visibilitychange", () => { if (document.hidden) close(); });
  window.addEventListener("blur", close); window.addEventListener("resize", close);

  document.getElementById("fc-edit").addEventListener("click", () => {
    const id = currentFichaId; close();
    if (id) openFichaModal(id);
  });

  const fcCite = document.getElementById("fc-cite");
  if (fcCite) {
    fcCite.addEventListener("click", () => {
      const id = currentFichaId; close();
      if (id) openCitationModal(id);
    });
  }
}

function countFichaMentions(name) {
  if (!name) return 0;
  const sheet = getActiveSheet();
  if (!sheet) return 0;
  const htmlText = (sheet.pages || []).join(" ");
  const tmp = document.createElement("div");
  tmp.innerHTML = htmlText;
  const rx = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(name.trim())}(?![\\p{L}\\p{N}_])`, "giu");
  return ((tmp.textContent || "").match(rx) || []).length;
}

/* ==========================================================================
   10. CONTROL DE IMÁGENES PEGADAS O INSERTADAS (REDIMENSIONADO Y ALINEACIÓN)
   ========================================================================== */
async function pickAndInsertImage() {
  const res = await apiPost("/api/file/pick-image", {});
  if (res && res.ok && res.data_url) {
    insertImageDataUrl(res.data_url);
  }
}

function insertImageDataUrl(dataUrl) {
  restoreSelection(false);
  const ed = getActiveRichEditor();
  if (!ed) return;
  if (document.activeElement !== ed) ed.focus();

  const img = document.createElement("img");
  img.src = dataUrl;
  img.style.maxWidth = "100%";
  img.style.height = "auto";
  img.style.width = "75%";

  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && ed.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    const r = sel.getRangeAt(0);
    r.deleteContents();
    r.insertNode(img);
  } else {
    ed.appendChild(img);
  }

  selectImageElement(img);
  scheduleProjectSave();
}

function selectImageElement(imgEl) {
  deselectImage();
  selectedImageEl = imgEl;
  imgEl.classList.add("img-selected");
  updateImageResizerOverlay();
}

function deselectImage() {
  if (selectedImageEl) {
    selectedImageEl.classList.remove("img-selected");
    selectedImageEl = null;
  }
  const box = document.getElementById("img-resizer");
  if (box) box.classList.remove("open");
}

function updateImageResizerOverlay() {
  const box = document.getElementById("img-resizer");
  if (!box || !selectedImageEl || !document.body.contains(selectedImageEl)) {
    deselectImage();
    return;
  }
  const rect = selectedImageEl.getBoundingClientRect();
  box.classList.add("open");
  box.style.left = `${Math.round(rect.left)}px`;
  box.style.top = `${Math.round(rect.top)}px`;
  box.style.width = `${Math.round(rect.width)}px`;
  box.style.height = `${Math.round(rect.height)}px`;
}

function setupImageResizerEvents() {
  const box = document.getElementById("img-resizer");
  if (!box) return;

  box.querySelectorAll(".img-bar button[data-img]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      if (!selectedImageEl) return;
      const act = btn.dataset.img;
      if (["25", "50", "75", "100"].includes(act)) {
        selectedImageEl.style.width = `${act}%`;
        selectedImageEl.style.maxWidth = "100%";
        selectedImageEl.style.height = "auto";
      } else if (act === "left") {
        selectedImageEl.style.marginLeft = "0";
        selectedImageEl.style.marginRight = "auto";
      } else if (act === "center") {
        selectedImageEl.style.marginLeft = "auto";
        selectedImageEl.style.marginRight = "auto";
      } else if (act === "right") {
        selectedImageEl.style.marginLeft = "auto";
        selectedImageEl.style.marginRight = "0";
      } else if (act === "delete") {
        selectedImageEl.remove();
        deselectImage();
        scheduleProjectSave();
        return;
      }
      updateImageResizerOverlay();
      scheduleProjectSave();
    });
  });

  box.querySelectorAll(".handle[data-h]").forEach((handle) => {
    handle.addEventListener("mousedown", (e) => {
      if (!selectedImageEl) return;
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startW = selectedImageEl.getBoundingClientRect().width;
      const dir = handle.dataset.h.includes("w") ? -1 : 1;
      const parentW = selectedImageEl.parentElement?.clientWidth || 600;

      const onMove = (ev) => {
        const nextW = Math.max(60, Math.min(parentW, startW + (ev.clientX - startX) * dir));
        selectedImageEl.style.width = `${Math.round(nextW)}px`;
        selectedImageEl.style.maxWidth = "100%";
        selectedImageEl.style.height = "auto";
        updateImageResizerOverlay();
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        scheduleProjectSave();
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  });
}

/* ==========================================================================
   11. RENDERIZADO PRINCIPAL (CHROME, PÁGINAS A4, PIZARRA, NOTAS, PARALELO)
   ========================================================================== */
function renderAll(forcePages = false) {
  renderTopChrome();
  if (forcePages) {
    renderPagesStack();
  }
  if (state.config.page.view_mode === "corkboard") {
    renderCorkboardView();
  }
  renderParallelPane();
  renderMarginNotes();
  renderSheetTabs();
  renderWikiPanel();
  renderLayersPanel();
  renderScrapsDrawer();
  updateStatusBar();
  window.StrataV8?.render();
}

function applyEditorTypographyVars() {
  const ed = state.config.editor;
  document.documentElement.style.setProperty("--editor-font", `"${ed.font_family || "Georgia"}", Georgia, serif`);
  if (document.body) {
    document.body.dataset.customFont = ed.custom_font ? "true" : "false";
  }
  document.documentElement.style.setProperty("--editor-size", `${ed.font_size || 16}px`);
  document.documentElement.style.setProperty("--editor-lh", String(ed.line_height || 1.75));
  document.documentElement.style.setProperty("--left-w", `${state.config.layout.left_width || 268}px`);
  document.documentElement.style.setProperty("--right-w", `${state.config.layout.right_width || 292}px`);
  document.documentElement.style.setProperty("--scraps-h", `${state.config.layout.scraps_height || 150}px`);

  const sheetLayout = document.getElementById("sheet-layout");
  if (sheetLayout) {
    sheetLayout.style.zoom = `${ed.zoom || 100}%`;
  }
}

function renderTopChrome() {
  updateDirtyIndicator();
  const cfg = state.config;
  document.body.dataset.theme = cfg.theme || "grafito";
  document.body.dataset.pageMargin = cfg.page.margin || "normal";
  document.body.classList.toggle("xray-active", Boolean(cfg.xray_mode));

  const xrayBtn = document.getElementById("btn-xray");
  if (xrayBtn) {
    xrayBtn.classList.toggle("on", Boolean(cfg.xray_mode));
  }

  // Visibilidad individual de paneles
  document.body.classList.toggle("hide-wiki", !cfg.panels.wiki);
  document.body.classList.toggle("hide-layers", !cfg.panels.layers);
  document.body.classList.toggle("hide-scraps", !cfg.panels.scraps);
  document.body.classList.toggle("hide-toolbar", !cfg.panels.toolbar || cfg.ribbon_collapsed);

  // Modo foco progresivo (0, 1, 2, 3)
  document.body.classList.remove("focus-1", "focus-2", "focus-3");
  if (cfg.focus_level >= 1 && cfg.focus_level <= 3) {
    document.body.classList.add(`focus-${cfg.focus_level}`);
  }
  const focusBtn = document.getElementById("btn-focus");
  const focusLbl = document.getElementById("focus-label");
  if (focusBtn && focusLbl) {
    focusBtn.classList.toggle("on", cfg.focus_level > 0);
    const names = ["Foco", "Foco 1", "Foco 2", "Zen"];
    focusLbl.textContent = names[cfg.focus_level] || "Foco";
  }

  // Interruptores superiores de paneles
  document.querySelectorAll(".panel-toggles .toggle-chip[data-panel]").forEach((btn) => {
    const key = btn.dataset.panel;
    const isOn = key === "toolbar" ? cfg.panels.toolbar && !cfg.ribbon_collapsed : Boolean(cfg.panels[key]);
    btn.classList.toggle("on", isOn);
  });

  // Título y chip de archivo
  const titleInput = document.getElementById("doc-title");
  if (titleInput && document.activeElement !== titleInput) {
    titleInput.value = state.project.document.title || "";
  }
  const fileChip = document.getElementById("file-chip");
  if (fileChip) fileChip.textContent = state.meta.fileName || "";

  // Controles de la cinta
  setFontControls(cfg.editor.font_family || "Georgia");
  document.getElementById("rb-line-height").value = String(cfg.editor.line_height || 1.75);
  document.getElementById("rb-zoom").value = String(cfg.editor.zoom || 100);

  const viewMode = cfg.page.view_mode || "pages";
  document.querySelectorAll("#seg-view button[data-view]").forEach((b) => {
    b.classList.toggle("on", b.dataset.view === viewMode);
  });

  const isCorkboard = viewMode === "corkboard";
  const sheetLayout = document.getElementById("sheet-layout");
  const corkboardView = document.getElementById("corkboard-view");
  if (sheetLayout) sheetLayout.hidden = isCorkboard;
  if (corkboardView) {
    corkboardView.hidden = !isCorkboard;
    if (isCorkboard) {
      hideTableToolbar();
      deselectImage();
      renderCorkboardView();
    }
  }

  const stack = document.getElementById("pages-stack");
  if (stack) {
    stack.classList.toggle("continuous", viewMode === "continuous");
  }

  // Atajos en el menú Archivo
  document.querySelectorAll("kbd[data-sc]").forEach((k) => {
    k.textContent = cfg.shortcuts[k.dataset.sc] || "";
  });

  applyEditorTypographyVars();
}

function renderCorkboardView() {
  const grid = document.getElementById("corkboard-grid");
  if (!grid) return;
  syncDOMPagesToState();

  const sheets = state.project.document.sheets || [];
  const activeId = getActiveSheet().id;
  grid.innerHTML = "";

  sheets.forEach((sheet, idx) => {
    const tmp = document.createElement("div");
    tmp.innerHTML = (sheet.pages || []).join(" ");
    const plain = (tmp.textContent || "").replace(/\s+/g, " ").trim();
    const words = plain ? plain.split(/\s+/).length : 0;
    const notesCount = (sheet.layers || []).reduce(
      (acc, l) => acc + (Array.isArray(l.annotations) ? l.annotations.length : 0),
      0
    );
    const layersCount = Math.max(1, (sheet.layers || []).length);

    const card = document.createElement("div");
    card.className = `cb-card ${sheet.id === activeId ? "active" : ""}`.trim();
    card.draggable = true;
    card.dataset.sheetId = sheet.id;

    card.innerHTML = `
      <div class="cb-card-head">
        <span class="cb-num">#${idx + 1}</span>
        <div class="cb-title"></div>
        <span class="drag-grip" title="Arrastra para reordenar"><i class="ic" data-i="grip"></i></span>
      </div>
      <div class="cb-excerpt"></div>
      <div class="cb-foot">
        <div class="cb-stats">
          <span><b>${words}</b> pal.</span>
          <span><b>${(sheet.pages || []).length}</b> pág.</span>
          <span><b>${layersCount}</b> cap. · <b>${notesCount}</b> notas</span>
        </div>
        <button type="button" class="cb-open-btn">Abrir →</button>
      </div>
    `;
    card.querySelector(".cb-title").textContent = sheet.title || `Sección ${idx + 1}`;
    card.querySelector(".cb-excerpt").textContent =
      plain.slice(0, 220) || "Sección vacía. Haz clic para comenzar a redactar.";
    injectIcons(card);

    card.addEventListener("click", () => {
      state.project.document.active_sheet_id = sheet.id;
      state.config.page.view_mode = "pages";
      state.ui.activePageIndex = 0;
      renderAll(true);
      scheduleConfigSave();
      scheduleProjectSave();
    });

    card.addEventListener("dragstart", (e) => {
      state.ui.draggedCorkboardSheetId = sheet.id;
      card.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", sheet.id);
    });

    card.addEventListener("dragend", () => {
      state.ui.draggedCorkboardSheetId = null;
      card.classList.remove("dragging");
      grid.querySelectorAll(".cb-card").forEach((c) => c.classList.remove("drag-over"));
    });

    card.addEventListener("dragover", (e) => {
      if (!state.ui.draggedCorkboardSheetId || state.ui.draggedCorkboardSheetId === sheet.id) return;
      e.preventDefault();
      card.classList.add("drag-over");
    });

    card.addEventListener("dragleave", () => {
      card.classList.remove("drag-over");
    });

    card.addEventListener("drop", (e) => {
      e.preventDefault();
      card.classList.remove("drag-over");
      const draggedId = state.ui.draggedCorkboardSheetId;
      if (!draggedId || draggedId === sheet.id) return;
      const fromIdx = sheets.findIndex((s) => s.id === draggedId);
      const toIdx = sheets.findIndex((s) => s.id === sheet.id);
      if (fromIdx < 0 || toIdx < 0) return;
      const [moved] = sheets.splice(fromIdx, 1);
      sheets.splice(toIdx, 0, moved);
      renderCorkboardView();
      renderSheetTabs();
      scheduleProjectSave();
      showToast("Orden de secciones actualizado");
    });

    grid.appendChild(card);
  });
}

function renderPagesStack() {
  deselectImage();
  hideTableToolbar();
  const stack = document.getElementById("pages-stack");
  if (!stack) return;
  const sheet = getActiveSheet();
  if (!sheet) return;

  stack.innerHTML = "";
  stack.classList.toggle("continuous", state.config.page.view_mode === "continuous");
  const pages = sheet.pages || ["<p><br></p>"];

  pages.forEach((pageHtml, idx) => {
    const pageEl = document.createElement("div");
    pageEl.className = "a4-page";
    pageEl.dataset.pageIndex = String(idx);

    const meta = document.createElement("div");
    meta.className = "page-meta";
    meta.innerHTML = `
      <span>${sheet.title} · Página ${idx + 1}</span>
      ${pages.length > 1 ? `<button class="btn-del-page" title="Eliminar esta página">Eliminar página</button>` : `<span></span>`}
    `;
    const delBtn = meta.querySelector(".btn-del-page");
    if (delBtn) {
      delBtn.addEventListener("click", () => {
        syncDOMPagesToState();
        if (sheet.pages.length <= 1) return;
        sheet.pages.splice(idx, 1);
        state.ui.activePageIndex = Math.max(0, idx - 1);
        renderPagesStack();
        renderMarginNotes();
        updateStatusBar();
        scheduleProjectSave();
      });
    }

    const editor = document.createElement("div");
    editor.className = "page-editor rich-editor";
    editor.contentEditable = "true";
    editor.setAttribute("role", "textbox");
    editor.setAttribute("aria-multiline", "true");
    editor.setAttribute("aria-label", `Texto de ${sheet.title} · Página ${idx + 1}`);
    editor.spellcheck = true;
    editor.lang = "es";
    editor.dataset.pageIndex = String(idx);
    editor.innerHTML = pageHtml || "<p><br></p>";

    ensureParagraphIds(editor);
    editor.querySelectorAll("img").forEach((img) => {
      img.style.maxWidth = "100%";
      img.style.height = "auto";
    });
    syncFichaHighlights(editor, false);
    syncXRayHighlights(editor, false);

    bindRichEditorEvents(editor, idx);

    const foot = document.createElement("div");
    foot.className = "page-foot";
    foot.innerHTML = `
      <span>Página ${idx + 1} de ${pages.length}</span>
      <button class="add-page"><i class="ic" data-i="plus"></i><span>Añadir página A4</span></button>
    `;
    injectIcons(foot);
    foot.querySelector(".add-page").addEventListener("click", () => addNewA4Page(idx));

    pageEl.appendChild(meta);
    pageEl.appendChild(editor);
    pageEl.appendChild(foot);
    stack.appendChild(pageEl);
  });

  requestAnimationFrame(() => renderMarginNotes());
  window.StrataV8?.editors();
}

function bindRichEditorEvents(editor, pageIdx = 0) {
  editor.addEventListener("focus", () => {
    state.ui.activePageIndex = pageIdx;
  });

  editor.addEventListener("beforeinput", e => window.StrataEditorial?.baseInput(e, editor));
  editor.addEventListener("keydown", (e) => handleEditorKeyDown(e, editor));

  editor.addEventListener("input", () => {
    state.ui.activePageIndex = pageIdx;
    ensureParagraphIds(editor);
    applyLiveAutoFormat(editor);
    syncFichaHighlights(editor, true);
    if (state.config.xray_mode) {
      syncXRayHighlights(editor, true);
    }
    syncDOMPagesToState();
    updateStatusBar();
    renderMarginNotes();
    if (selectedImageEl) updateImageResizerOverlay();
    scheduleProjectSave();
  });

  editor.addEventListener("mouseup", () => {
    setTimeout(() => captureSelectionAndSyncToolbar(true), 10);
  });

  editor.addEventListener("keyup", () => {
    captureSelectionAndSyncToolbar(false);
  });

  editor.addEventListener("click", (e) => {
    const img = e.target.closest("img");
    if (img && editor.contains(img)) {
      selectImageElement(img);
    } else if (selectedImageEl) {
      deselectImage();
    }

    const cell = e.target.closest("table.strata-table td, table.strata-table th");
    if (cell && editor.contains(cell)) {
      selectTableCell(cell);
    } else {
      hideTableToolbar();
    }

    const fnRef = e.target.closest("sup.footnote-ref");
    if (fnRef && editor.contains(fnRef)) {
      const fnNum = (fnRef.dataset.fn || fnRef.textContent || "").replace(/\D+/g, "");
      const sec = editor.querySelector(".footnotes-section");
      if (sec) {
        const items = sec.querySelectorAll(".footnote-item");
        const targetItem = items[Math.max(0, (parseInt(fnNum, 10) || 1) - 1)] || sec;
        targetItem.scrollIntoView({ behavior: "smooth", block: "center" });
        targetItem.classList.remove("anchor-flash");
        void targetItem.offsetWidth;
        targetItem.classList.add("anchor-flash");
      }
    }
  });

  // Pegado de imágenes y limpieza inteligente de formato externo (Word / Google Docs)
  editor.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items || [];
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        e.preventDefault();
        const blob = item.getAsFile();
        if (!blob) return;
        const reader = new FileReader();
        reader.onload = (ev) => insertImageDataUrl(ev.target.result);
        reader.readAsDataURL(blob);
        return;
      }
    }
    const htmlData = e.clipboardData?.getData("text/html");
    const plainData = e.clipboardData?.getData("text/plain");
    if (state.config.autoformat.sanitize_paste) {
      if (htmlData) {
        e.preventDefault();
        const clean = sanitizeExternalHtml(htmlData);
        insertPastedHtmlCleanly(editor, clean);
      } else if (plainData) {
        e.preventDefault();
        insertPlainTextCleanly(editor, plainData);
      }
    } else if (plainData && !htmlData && plainData.includes("\n")) {
      e.preventDefault();
      insertPlainTextCleanly(editor, plainData);
    }
  });

  // Arrastrar selección hacia el cajón de recortes
  editor.addEventListener("dragstart", () => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) {
      state.ui.draggedSelectionText = sel.toString();
    }
  });

  // 4. DRAG & DROP DE CAPAS DIRECTAMENTE SOBRE CUALQUIER PÁRRAFO + RECORTES
  editor.addEventListener("dragover", (e) => {
    const layerId = state.ui.draggedLayerId;
    const scrapId = state.ui.draggedScrapId;
    if (!layerId && !scrapId) return;
    e.preventDefault();

    if (layerId) {
      const layer = getSheetLayers().find((l) => l.id === layerId);
      const targetBlock = findParagraphUnderPoint(editor, e.clientX, e.clientY);
      clearDropTargetHighlights();
      if (targetBlock && layer) {
        targetBlock.classList.add("drop-target");
        targetBlock.style.setProperty("--drop-c", layer.color || "#6366F1");
        showDropHint(e.clientX, e.clientY, `+ Anclar nota de «${layer.name}»`, layer.color);
      }
    }
  });

  editor.addEventListener("dragleave", (e) => {
    if (!editor.contains(e.relatedTarget)) {
      clearDropTargetHighlights();
      hideDropHint();
    }
  });

  editor.addEventListener("drop", (e) => {
    clearDropTargetHighlights();
    hideDropHint();

    // Caso A: Soltar una Capa sobre un párrafo -> crear nota anclada y enfocarla
    const layerId = e.dataTransfer?.getData("application/x-strata-layer") || state.ui.draggedLayerId;
    if (layerId) {
      e.preventDefault();
      state.ui.draggedLayerId = null;
      const targetBlock = findParagraphUnderPoint(editor, e.clientX, e.clientY) || editor.querySelector("p, h1, h2, h3");
      if (targetBlock) {
        ensureParagraphIds(editor);
        anchorNewNoteToBlock(layerId, targetBlock);
      }
      return;
    }

    // Caso B: Soltar un Recorte en la hoja
    const scrapId = e.dataTransfer?.getData("application/x-strata-scrap") || state.ui.draggedScrapId;
    if (scrapId) {
      e.preventDefault();
      state.ui.draggedScrapId = null;
      const scrap = state.project.scraps.find((s) => s.id === scrapId);
      if (!scrap) return;
      editor.focus({ preventScroll: true });

      if (document.caretRangeFromPoint) {
        const r = document.caretRangeFromPoint(e.clientX, e.clientY);
        if (r && editor.contains(r.startContainer)) {
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(r);
          lastCaretRange = r.cloneRange();
        } else return;
      }
      document.execCommand("insertText", false, scrap.text);
      state.project.scraps = state.project.scraps.filter((s) => s.id !== scrapId);
      renderScrapsDrawer();
      scheduleProjectSave();
    }
  });
}

const _PASTE_BLOCK_TAGS = new Set([
  "P", "H1", "H2", "H3", "UL", "OL", "LI", "BLOCKQUOTE", "HR", "TABLE", "PRE"
]);

function _wrapCssInlineFormatting(frag, style) {
  if (!style || !frag.childNodes.length) return frag;
  let current = frag;
  const va = (style.verticalAlign || "").toLowerCase();
  if (va === "super") {
    const sup = document.createElement("sup");
    sup.appendChild(current);
    current = sup;
  } else if (va === "sub") {
    const sub = document.createElement("sub");
    sub.appendChild(current);
    current = sub;
  }
  const td = `${style.textDecoration || ""} ${style.textDecorationLine || ""}`.toLowerCase();
  if (td.includes("line-through")) {
    const s = document.createElement("s");
    s.appendChild(current);
    current = s;
  }
  if (td.includes("underline")) {
    const u = document.createElement("u");
    u.appendChild(current);
    current = u;
  }
  if ((style.fontStyle || "").toLowerCase() === "italic") {
    const em = document.createElement("em");
    em.appendChild(current);
    current = em;
  }
  const fw = (style.fontWeight || "").toLowerCase().trim();
  const fwNum = parseInt(fw, 10);
  if (fw === "bold" || fw === "bolder" || (!isNaN(fwNum) && fwNum >= 600)) {
    const strong = document.createElement("strong");
    strong.appendChild(current);
    current = strong;
  }
  const out = document.createDocumentFragment();
  out.appendChild(current);
  return out;
}

function sanitizeExternalHtml(rawHtml) {
  const doc = new DOMParser().parseFromString(rawHtml, "text/html");
  doc.querySelectorAll("script, style, meta, link, title, xml, svg, head").forEach((n) => n.remove());

  const allowedTags = new Set([
    "P", "H1", "H2", "H3", "STRONG", "B", "EM", "I", "U", "S", "SUB", "SUP",
    "UL", "OL", "LI", "BLOCKQUOTE", "BR", "HR",
    "TABLE", "THEAD", "TBODY", "TR", "TH", "TD"
  ]);

  function resolveSemanticTag(node) {
    let tag = node.tagName.toUpperCase();
    const cls = (node.className && typeof node.className === "string") ? node.className.toLowerCase() : "";
    if (tag === "H4" || tag === "H5" || tag === "H6") return "H3";
    if (tag === "P" || tag === "DIV") {
      if (/msoheading1|msotitle/.test(cls)) return "H1";
      if (/msoheading2|msosubtitle/.test(cls)) return "H2";
      if (/msoheading3/.test(cls)) return "H3";
      if (/msoquote|msointensequote/.test(cls)) return "BLOCKQUOTE";
    }
    if (tag === "DIV") {
      const hasBlockChild = [...node.children].some((c) => {
        const ct = c.tagName.toUpperCase();
        return ct === "DIV" || _PASTE_BLOCK_TAGS.has(ct);
      });
      return hasBlockChild ? "UNWRAP" : "P";
    }
    // Google Docs envuelve todo el portapapeles en <b id="docs-internal-guid-..." style="font-weight:normal">
    if (tag === "B" || tag === "STRONG") {
      const fw = (node.style?.fontWeight || "").toLowerCase().trim();
      if (
        (node.id && node.id.startsWith("docs-internal-guid")) ||
        fw === "normal" ||
        fw === "400" ||
        [...node.children].some((c) => _PASTE_BLOCK_TAGS.has(c.tagName.toUpperCase()) || c.tagName.toUpperCase() === "DIV")
      ) {
        return "UNWRAP";
      }
      return "STRONG";
    }
    if (tag === "I") return "EM";
    if (tag === "STRIKE" || tag === "DEL") return "S";
    return tag;
  }

  function cleanNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.nodeValue.replace(/\u00a0/g, " "));
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return document.createDocumentFragment();
    const origTag = node.tagName.toUpperCase();
    if (origTag.includes(":")) return document.createDocumentFragment(); // e.g., <o:p> de Word

    const tag = resolveSemanticTag(node);
    let frag = document.createDocumentFragment();
    node.childNodes.forEach((ch) => frag.appendChild(cleanNode(ch)));

    if (tag === "SPAN") {
      return _wrapCssInlineFormatting(frag, node.style);
    }
    if (tag === "UNWRAP" || !allowedTags.has(tag)) {
      return frag;
    }

    // En párrafos normales conservar cursiva/negrita de spans internos, pero ignorar font-size/font-family
    if (tag === "P") {
      const plain = (frag.textContent || "").trim();
      if (!plain && !frag.querySelector?.("br, img")) {
        return document.createDocumentFragment();
      }
      if (/^(?:\*\s*\*\s*\*[\s*]*|-\s*-\s*-[\s-]*)$/.test(plain)) {
        const hr = document.createElement("hr");
        hr.className = "scene-divider";
        return hr;
      }
    }

    // Evitar <strong> redundante envolviendo encabezados completos
    if (tag === "H1" || tag === "H2" || tag === "H3") {
      if (frag.childNodes.length === 1 && frag.firstChild.nodeType === 1 && frag.firstChild.tagName === "STRONG") {
        const unwrapped = document.createDocumentFragment();
        unwrapped.append(...frag.firstChild.childNodes);
        frag = unwrapped;
      }
    }

    const el = document.createElement(tag.toLowerCase());
    if (tag === "P" || tag === "H1" || tag === "H2" || tag === "H3" || tag === "BLOCKQUOTE" || tag === "LI") {
      el.dataset.pid = uid("p");
    }
    if (tag === "TABLE") el.className = "strata-table";
    if (tag === "HR") el.className = "scene-divider";
    const ta = (node.style?.textAlign || node.getAttribute("align") || "").toLowerCase().trim();
    if ((tag === "P" || tag === "H1" || tag === "H2" || tag === "H3") && (ta === "center" || ta === "right")) {
      el.style.textAlign = ta;
    }
    el.appendChild(frag);
    return el;
  }

  const wrapper = document.createElement("div");
  doc.body.childNodes.forEach((ch) => wrapper.appendChild(cleanNode(ch)));
  return wrapper.innerHTML;
}

function insertPlainTextCleanly(editor, plainText) {
  const normalized = String(plainText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalized) return;
  if (!normalized.includes("\n")) {
    document.execCommand("insertText", false, normalized);
    ensureParagraphIds(editor);
    syncDOMPagesToState();
    updateStatusBar();
    scheduleProjectSave();
    return;
  }
  const lines = normalized.split("\n");
  const hasBlankLines = lines.slice(1, -1).some((l) => !l.trim());
  const rawParas = hasBlankLines
    ? normalized.split(/\n\s*\n+/).map((p) => p.replace(/\n+/g, " ").trim()).filter(Boolean)
    : lines.map((l) => l.trim()).filter(Boolean);

  const wrapper = document.createElement("div");
  rawParas.forEach((txt) => {
    if (/^(?:\*\s*\*\s*\*[\s*]*|-\s*-\s*-[\s-]*)$/.test(txt)) {
      const hr = document.createElement("hr");
      hr.className = "scene-divider";
      wrapper.appendChild(hr);
    } else {
      const p = document.createElement("p");
      p.dataset.pid = uid("p");
      p.textContent = txt;
      wrapper.appendChild(p);
    }
  });
  insertPastedHtmlCleanly(editor, wrapper.innerHTML);
}

function insertPastedHtmlCleanly(editor, cleanHtml) {
  if (!cleanHtml) return;
  const temp = document.createElement("div");
  temp.innerHTML = cleanHtml;

  const hasBlocks = [...temp.children].some((el) => _PASTE_BLOCK_TAGS.has(el.tagName.toUpperCase()));
  if (!hasBlocks) {
    document.execCommand("insertHTML", false, cleanHtml);
    ensureParagraphIds(editor);
    syncFichaHighlights(editor, false);
    syncDOMPagesToState();
    updateStatusBar();
    renderMarginNotes();
    scheduleProjectSave();
    return;
  }

  // Normalizar cualquier texto suelto entre bloques en un <p>
  const blocksToInsert = [];
  let inlineBuf = [];
  const flushInline = () => {
    if (!inlineBuf.length) return;
    const p = document.createElement("p");
    p.dataset.pid = uid("p");
    inlineBuf.forEach((n) => p.appendChild(n));
    inlineBuf = [];
    if (p.textContent.trim() || p.querySelector("img, br")) {
      blocksToInsert.push(p);
    }
  };
  [...temp.childNodes].forEach((n) => {
    if (n.nodeType === 1 && _PASTE_BLOCK_TAGS.has(n.tagName.toUpperCase())) {
      flushInline();
      blocksToInsert.push(n);
    } else {
      inlineBuf.push(n);
    }
  });
  flushInline();
  if (!blocksToInsert.length) return;

  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !editor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    editor.append(...blocksToInsert);
  } else {
    const range = sel.getRangeAt(0);
    if (!range.collapsed) {
      range.deleteContents();
    }
    const caretElem = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const currentBlock = caretElem && caretElem !== editor ? caretElem.closest("p, h1, h2, h3, blockquote") : null;

    // Caso 1: Se pega una sola línea corta (título) dentro de un H1/H2/H3 -> mantener el encabezado
    if (
      currentBlock &&
      currentBlock.matches("h1, h2, h3") &&
      blocksToInsert.length === 1 &&
      blocksToInsert[0].tagName === "P" &&
      blocksToInsert[0].textContent.trim().length <= 90
    ) {
      const frag = document.createDocumentFragment();
      frag.append(...blocksToInsert[0].childNodes);
      range.insertNode(frag);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
      lastCaretRange = range.cloneRange();
      savedSelectionRange = null;
      ensureParagraphIds(editor);
      syncFichaHighlights(editor, false);
      syncDOMPagesToState();
      updateStatusBar();
      renderMarginNotes();
      scheduleProjectSave();
      return;
    }

    // Caso 2: Pegar bloques (párrafos / capítulos) sin quedar atrapado dentro de H1/H2/H3 ni anidar <p>
    if (currentBlock && editor.contains(currentBlock)) {
      const tailRange = document.createRange();
      tailRange.selectNodeContents(currentBlock);
      tailRange.setStart(range.startContainer, range.startOffset);
      const tailFrag = tailRange.extractContents();
      const hasTailContent = (tailFrag.textContent || "").trim().length > 0 || Boolean(tailFrag.querySelector?.("img"));
      const hasHeadContent = (currentBlock.textContent || "").trim().length > 0 || Boolean(currentBlock.querySelector("img"));

      if (
        !hasHeadContent &&
        currentBlock.matches("h1, h2, h3") &&
        blocksToInsert.length > 1 &&
        blocksToInsert[0].tagName === "P"
      ) {
        const firstTxt = (blocksToInsert[0].textContent || "").trim();
        if (firstTxt.length > 0 && firstTxt.length <= 65 && !/[.!?…:;]$/.test(firstTxt)) {
          const promoted = document.createElement(currentBlock.tagName.toLowerCase());
          promoted.dataset.pid = blocksToInsert[0].dataset.pid || uid("p");
          promoted.append(...blocksToInsert[0].childNodes);
          blocksToInsert[0] = promoted;
        }
      }
      let anchor = currentBlock;
      blocksToInsert.forEach((blk) => {
        anchor.after(blk);
        anchor = blk;
      });

      if (hasTailContent) {
        const tailBlock = document.createElement(currentBlock.matches("h1, h2, h3") ? "p" : currentBlock.tagName.toLowerCase());
        tailBlock.dataset.pid = uid("p");
        tailBlock.appendChild(tailFrag);
        anchor.after(tailBlock);
      }
      if (!hasHeadContent) {
        currentBlock.remove();
      }
    } else {
      const frag = document.createDocumentFragment();
      blocksToInsert.forEach((b) => frag.appendChild(b));
      range.insertNode(frag);
    }

    // Colocar el cursor al final del último bloque pegado
    const lastBlk = blocksToInsert[blocksToInsert.length - 1];
    if (lastBlk && lastBlk.isConnected) {
      const endRange = document.createRange();
      endRange.selectNodeContents(lastBlk);
      endRange.collapse(false);
      sel.removeAllRanges();
      sel.addRange(endRange);
      lastCaretRange = endRange.cloneRange();
      savedSelectionRange = null;
    }
  }

  ensureParagraphIds(editor);
  syncFichaHighlights(editor, false);
  if (state.config.xray_mode) syncXRayHighlights(editor, false);
  syncDOMPagesToState();
  updateStatusBar();
  renderMarginNotes();
  scheduleProjectSave();
}

function findParagraphUnderPoint(editorEl, x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el || !editorEl.contains(el)) return null;
  const block = el.closest("p, h1, h2, h3, blockquote, li");
  return block && editorEl.contains(block) ? block : null;
}

function clearDropTargetHighlights() {
  document.querySelectorAll(".drop-target").forEach((el) => el.classList.remove("drop-target"));
}

function showDropHint(x, y, text, color) {
  const hint = document.getElementById("drop-hint");
  if (!hint) return;
  hint.textContent = text;
  hint.style.setProperty("--c", color || "var(--accent)");
  hint.style.left = `${x + 14}px`;
  hint.style.top = `${y + 14}px`;
  hint.classList.add("open");
}

function hideDropHint() {
  const hint = document.getElementById("drop-hint");
  if (hint) hint.classList.remove("open");
}

function addNewA4Page(afterIndex = null) {
  syncDOMPagesToState();
  const sheet = getActiveSheet();
  if (!sheet) return;
  const idx = afterIndex !== null ? afterIndex + 1 : sheet.pages.length;
  sheet.pages.splice(
    idx,
    0,
    `<div class="strata-manual-break" data-manual-break="true" contenteditable="false"></div><p data-pid="${uid("p")}"><br></p>`
  );
  state.ui.activePageIndex = idx;
  renderPagesStack();
  updateStatusBar();
  scheduleProjectSave();

  requestAnimationFrame(() => {
    const newEd = document.querySelector(`.page-editor[data-page-index="${idx}"]`);
    if (newEd) {
      newEd.focus();
      newEd.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  });
  showToast(`Página ${idx + 1} añadida`);
}

/* ==========================================================================
   12. ANOTACIONES DE CAPA ANCLADAS A PÁRRAFOS Y VISTA PARALELA
   ========================================================================== */
function getAllBlocksInActiveSheet() {
  return [...document.querySelectorAll("#pages-stack .page-editor")].flatMap((ed) => [
    ...ed.querySelectorAll("p, h1, h2, h3, blockquote, li")
  ]);
}

function anchorNewNoteToBlock(layerId, blockEl, quoteText = "") {
  const layers = getSheetLayers();
  let layer = layers.find((l) => l.id === layerId);
  if (!layer || layer.is_base) {
    layer = layers.find((l) => !l.is_base);
  }
  if (!layer) {
    showToast("Crea primero una capa superior en este capítulo para anclar notas");
    return;
  }

  layer.visible = true;
  setActiveLayerId(layer.id);

  if (!blockEl.dataset.pid) blockEl.dataset.pid = uid("p");
  const allBlocks = getAllBlocksInActiveSheet();
  const pIndex = Math.max(1, allBlocks.indexOf(blockEl) + 1);

  const newAnn = {
    id: uid("ann"),
    sheet_id: getActiveSheet().id,
    anchor_pid: blockEl.dataset.pid,
    anchor_paragraph: pIndex,
    quote: quoteText || "",
    text: ""
  };

  layer.annotations = layer.annotations || [];
  layer.annotations.push(newAnn);

  blockEl.classList.remove("anchor-flash");
  void blockEl.offsetWidth;
  blockEl.classList.add("anchor-flash");

  syncDOMPagesToState();
  renderLayersPanel();
  renderMarginNotes(newAnn.id);
  scheduleProjectSave();
}

function createMarginNoteAtSelection() {
  hideMiniToolbar();
  restoreSelection(true);
  const sel = window.getSelection();
  let blockEl = null;
  let quote = "";

  if (sel && sel.rangeCount > 0) {
    const r = sel.getRangeAt(0);
    if (!r.collapsed) quote = r.toString().trim().slice(0, 90);
    const node = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    blockEl = node?.closest("p, h1, h2, h3, blockquote, li");
  }

  if (!blockEl) {
    const ed = getActiveRichEditor();
    blockEl = ed?.querySelector("p, h1, h2, h3, blockquote, li");
  }
  if (!blockEl) return;

  const targetLayer = getActiveLayer();
  anchorNewNoteToBlock(targetLayer ? targetLayer.id : null, blockEl, quote);
}

function renderMarginNotes(focusNoteId = null) {
  const col = document.getElementById("notes-col");
  const layout = document.getElementById("sheet-layout");
  if (!col || !layout) return;

  const activeSheetId = getActiveSheet().id;
  const visibleLayers = getSortedLayers().filter((l) => !l.is_base && l.visible !== false);

  const items = [];
  visibleLayers.forEach((layer) => {
    (layer.annotations || []).forEach((ann) => {
      if (!ann.sheet_id || ann.sheet_id === activeSheetId) {
        items.push({ layer, ann });
      }
    });
  });

  col.innerHTML = "";
  if (!items.length) return;

  const allBlocks = getAllBlocksInActiveSheet();
  const layoutRect = layout.getBoundingClientRect();
  const zoomFactor = (state.config.editor.zoom || 100) / 100;

  // Calcular posición vertical de cada nota alineada con su párrafo anclado
  const positioned = items.map(({ layer, ann }) => {
    let block = allBlocks.find((b) => b.dataset.pid && b.dataset.pid === ann.anchor_pid);
    if (!block && ann.anchor_paragraph) {
      block = allBlocks[Math.min(allBlocks.length - 1, Math.max(0, ann.anchor_paragraph - 1))];
    }
    let desiredTop = 16;
    if (block) {
      const bRect = block.getBoundingClientRect();
      desiredTop = Math.max(0, (bRect.top - layoutRect.top) / zoomFactor - 40);
    }
    return { layer, ann, block, desiredTop };
  });

  positioned.sort((a, b) => a.desiredTop - b.desiredTop);

  let minTop = 0;
  positioned.forEach(({ layer, ann, block, desiredTop }) => {
    const card = document.createElement("div");
    card.className = "note-card strata-layer-annotation";
    card.dataset.export = "ignore";
    card.dataset.noteId = ann.id;
    card.style.setProperty("--c", layer.color || "#C98F45");
    card.style.opacity = String((layer.opacity ?? 100) / 100);

    const top = Math.max(minTop, Math.round(desiredTop));
    card.style.top = `${top}px`;

    card.innerHTML = `
      <div class="nc-head">
        <span class="nc-layer" title="Ir al párrafo anclado">${_strataEscHtml(layer.name)}</span>
        <button class="icon-btn btn-del-note" title="Eliminar nota"><i class="ic" data-i="x"></i></button>
      </div>
      ${ann.quote ? `<div class="nc-quote">«${_strataEscHtml(ann.quote)}»</div>` : ""}
      <div class="nc-body" contenteditable="true" spellcheck="true"></div>
    `;
    injectIcons(card);

    const bodyEl = card.querySelector(".nc-body");
    bodyEl.textContent = ann.text || "";

    bodyEl.addEventListener("focus", () => {
      card.classList.add("focused");
      if (block) {
        block.classList.remove("anchor-flash");
        void block.offsetWidth;
        block.classList.add("anchor-flash");
      }
    });
    bodyEl.addEventListener("blur", () => card.classList.remove("focused"));

    bodyEl.addEventListener("input", () => {
      ann.text = bodyEl.textContent;
      scheduleProjectSave();
    });

    card.querySelector(".nc-layer").addEventListener("click", () => {
      if (block) {
        block.scrollIntoView({ behavior: "smooth", block: "center" });
        block.classList.remove("anchor-flash");
        void block.offsetWidth;
        block.classList.add("anchor-flash");
      }
    });

    card.querySelector(".btn-del-note").addEventListener("click", () => {
      layer.annotations = (layer.annotations || []).filter((a) => a.id !== ann.id);
      renderMarginNotes();
      renderLayersPanel();
      scheduleProjectSave();
    });

    col.appendChild(card);
    minTop = top + (card.offsetHeight || 86) + 10;

    if (focusNoteId && ann.id === focusNoteId) {
      requestAnimationFrame(() => {
        bodyEl.focus();
      });
    }
  });
}

function renderParallelPane() {
  const pane = document.getElementById("parallel-pane");
  const editor = document.getElementById("parallel-editor");
  if (!pane || !editor) return;

  const layer = getSheetLayers().find((l) => l.id === state.ui.parallelLayerId && !l.is_base);
  if (!layer) {
    pane.hidden = true;
    state.ui.parallelLayerId = null;
    return;
  }

  pane.hidden = false;
  pane.style.setProperty("--c", layer.color || "#C98F45");
  document.getElementById("parallel-dot").style.background = layer.color || "#C98F45";
  document.getElementById("parallel-title").textContent = layer.name;

  if (document.activeElement !== editor) {
    editor.innerHTML = _strataSanitizeHtml(layer.overlay_html || "<p><br></p>");
    syncFichaHighlights(editor, false);
  }
}

/* ==========================================================================
   13. PANEL IZQUIERDO (WIKI), PANEL DERECHO (CAPAS), RECORTES Y PESTAÑAS
   ========================================================================== */
function renderWikiPanel() {
  const catsEl = document.getElementById("ficha-cats");
  const listEl = document.getElementById("ficha-list");
  if (!catsEl || !listEl) return;

  const fichas = state.project.fichas || [];
  const categories = ["ALL", ...new Set([...(state.project.categories || []).map(c => c.name), ...fichas.map((f) => f.category || "General")])];
  if (!categories.includes(state.ui.fichaCategory)) state.ui.fichaCategory = "ALL";

  catsEl.innerHTML = "";
  categories.forEach((cat) => {
    const b = document.createElement("button");
    b.className = state.ui.fichaCategory === cat ? "on" : "";
    b.dataset.category = cat;
    b.textContent = cat === "ALL" ? "Todas" : cat;
    b.addEventListener("click", () => {
      state.ui.fichaCategory = cat;
      renderWikiPanel();
    });
    catsEl.appendChild(b);
  });
  window.StrataV8?.categoryControls(catsEl);

  const q = (state.ui.fichaSearch || "").trim().toLowerCase();
  const filtered = fichas.filter((f) => {
    const matchCat = state.ui.fichaCategory === "ALL" || (f.category || "General") === state.ui.fichaCategory;
    const propsText = Array.isArray(fichaProps(f))
      ? fichaProps(f).map((p) => `${p.key} ${p.value}`).join(" ").toLowerCase()
      : "";
    const matchQ =
      !q ||
      f.name.toLowerCase().includes(q) ||
      (f.description || "").toLowerCase().includes(q) ||
      propsText.includes(q);
    return matchCat && matchQ && (!window.Strata95 || Strata95.matchesWiki(f));
  });

  listEl.innerHTML = "";
  if (!filtered.length) {
    listEl.innerHTML = `<div class="empty-hint">Sin fichas en esta vista.<br>Pulsa + para añadir fuentes, datos, personajes o conceptos.</div>`;
    return;
  }

  filtered.forEach((ficha) => {
    const row = document.createElement("div");
    row.dataset.fichaId = ficha.id;
    row.className = `ficha-row view-${ficha.card_view || state.config.wiki_view || "portrait"}`;
    row.tabIndex = 0; row.setAttribute("role", "button"); row.setAttribute("aria-label", `${ficha.name} · Abrir ficha`);
    row.style.setProperty("--c", ficha.color || "#6889B5");
    const initial = (ficha.name || "?").trim().charAt(0).toUpperCase();
    const props = visibleFichaProps(ficha).slice(0, 3);

    row.innerHTML = `
      <div class="fr-avatar">
        ${ficha.image ? `<img alt="" />` : `<span>${_strataEscHtml(initial)}</span>`}
      </div>
      <div class="fr-main">
        <div class="fr-top">
          <span class="fr-name"></span>
          <span class="pill" style="--pill-color:${_strataSafeCssColor(ficha.color, "#6889B5")}"></span>
        </div>
        <div class="fr-desc"></div>
        ${props.length ? `<div class="fr-props"></div>` : ""}
      </div>
    `;
    if (ficha.image) row.querySelector(".fr-avatar img").src = ficha.image;
    row.querySelector(".fr-name").textContent = ficha.name;
    row.querySelector(".pill").textContent = ficha.category || "General";
    row.querySelector(".fr-desc").textContent = ficha.description || "";

    const propsEl = row.querySelector(".fr-props");
    if (propsEl && props.length) {
      props.forEach((p) => {
        const chip = document.createElement("span");
        chip.className = "fr-prop-chip";
        const b = document.createElement("b");
        b.textContent = `${String(p.key || "").replace(/[:：\s]+$/, "").trim()}: `;
        chip.appendChild(b);
        chip.appendChild(document.createTextNode(p.value));
        propsEl.appendChild(chip);
      });
    }

    row.addEventListener("contextmenu", e => { e.preventDefault(); e.stopPropagation(); closeAllMenusAndPopovers(); openFichaModal(ficha.id); });
    row.addEventListener("click", () => window.Strata95 ? Strata95.inspectFicha(ficha) : openFichaModal(ficha.id));
    row.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); row.click(); }
    });
    row.querySelector(".fr-avatar").addEventListener("click", (e) => {
      if (!ficha.image) return;
      e.stopPropagation();
      window.StrataV8?.lightbox(ficha.image, ficha.name);
    });
    if (!ficha.image) row.querySelector(".fr-avatar")?.remove();
    listEl.appendChild(row);
  });
}

function fichaProps(ficha) {
  if (!ficha || !Array.isArray(ficha.properties)) return [];
  return ficha.properties.filter((p) => p && (String(p.key || "").trim() || String(p.value || "").trim()));
}

function visibleFichaProps(ficha) {
  const narrative = /^(personajes?|lugares?|lugar)$/i.test((ficha.category || "").trim());
  return fichaProps(ficha).filter((p) => {
    const key = String(p.key || "").trim().replace(/:$/, "").toLowerCase();
    const bibliographic = /^(fuente\s*\/\s*autor|fecha\s*\/\s*año|fuente|autor|fecha|año)$/.test(key);
    return String(p.value || "").trim() && !(narrative && bibliographic);
  });
}

function renderLayersPanel() {
  const listEl = document.getElementById("layer-list");
  if (!listEl) return;
  listEl.innerHTML = "";

  const activeSheet = getActiveSheet();
  const badgeEl = document.getElementById("layer-sheet-badge");
  if (badgeEl) {
    badgeEl.textContent = activeSheet.title || "Capítulo";
  }

  const activeLayerId = getActiveLayerId();
  const sorted = getSortedLayers(activeSheet);
  sorted.forEach((layer) => {
    const isActive = activeLayerId === layer.id;
    const isParallel = state.ui.parallelLayerId === layer.id;
    const isVisible = layer.visible !== false;
    const notesCount = (layer.annotations || []).filter((a) => !a.sheet_id || a.sheet_id === activeSheet.id).length;

    const row = document.createElement("div");
    row.className = `layer-row ${isActive ? "active" : ""} ${!isVisible ? "hidden-layer" : ""}`.trim();
    row.dataset.layerId = layer.id;
    row.style.setProperty("--c", layer.color || "#6889B5");
    row.draggable = false;

    row.innerHTML = `
      <div class="lr-top">
        <span class="drag-grip" title="${layer.is_base ? "Capa Base fija" : "Arrastra para reordenar o suelta sobre un párrafo"}">
          <i class="ic" data-i="grip"></i>
        </span>
        <span class="lr-swatch"></span>
        <span class="lr-name">${_strataEscHtml(layer.name)}</span>
        ${layer.is_base ? `<span class="lr-base-tag">Base</span>` : ""}
        <div class="lr-actions">
          ${
            !layer.is_base
              ? `<button class="icon-btn btn-layer-parallel ${isParallel ? "on" : ""}" title="Abrir en Vista Paralela junto al manuscrito"><i class="ic" data-i="columns"></i></button>
                 <button class="icon-btn btn-layer-edit" title="Editar capa"><i class="ic" data-i="edit"></i></button>
                 <button class="icon-btn btn-layer-delete" title="Eliminar capa"><i class="ic" data-i="trash"></i></button>`
              : ""
          }
          <button class="icon-btn lr-eye ${!isVisible ? "off" : ""}" title="${isVisible ? "Ocultar capa" : "Mostrar capa"}">
            <i class="ic" data-i="${isVisible ? "eyeOpen" : "eyeOff"}"></i>
          </button>
        </div>
      </div>
      <div class="lr-meta">
        <span class="lr-desc">${_strataEscHtml(layer.description || (layer.is_base ? "Manuscrito principal" : "Capa de anotaciones"))}</span>
        ${!layer.is_base ? `<span class="lr-notes-badge">${notesCount} nota${notesCount === 1 ? "" : "s"}</span>` : ""}
        ${
          !layer.is_base
            ? `<div class="lr-figma-opacity" draggable="false" title="Opacidad de las notas de esta capa">
                 <input type="range" class="layer-opacity-slider" min="15" max="100" value="${layer.opacity ?? 100}" draggable="false" />
                 <span class="lr-op-val">${layer.opacity ?? 100}%</span>
               </div>`
            : ""
        }
      </div>
    `;
    injectIcons(row);
    row.querySelector(".btn-layer-delete")?.addEventListener("click", (e) => {
      e.stopPropagation(); window.StrataV8?.deleteLayer(layer.id);
    });

    // Seleccionar capa activa al hacer clic en la fila
    row.addEventListener("click", (e) => {
      if (e.target.closest("button, input")) return;
      setActiveLayerId(layer.id);
      renderLayersPanel();
      updateStatusBar();
    });

    // Botón Vista Paralela
    const btnParallel = row.querySelector(".btn-layer-parallel");
    if (btnParallel) {
      btnParallel.addEventListener("click", (e) => {
        e.stopPropagation();
        state.ui.parallelLayerId = state.ui.parallelLayerId === layer.id ? null : layer.id;
        renderParallelPane();
        renderLayersPanel();
        renderMarginNotes();
      });
    }

    // Botón Editar Capa
    const btnEdit = row.querySelector(".btn-layer-edit");
    if (btnEdit) {
      btnEdit.addEventListener("click", (e) => {
        e.stopPropagation();
        openLayerModal(layer.id);
      });
    }

    // Botón Visibilidad (Ojo)
    const btnEye = row.querySelector(".lr-eye");
    if (btnEye) {
      btnEye.addEventListener("click", (e) => {
        e.stopPropagation();
        if (layer.is_base) return;
        layer.visible = !isVisible;
        window.StrataV8?.applyLayers();
        renderLayersPanel();
        renderMarginNotes();
        scheduleProjectSave();
      });
    }

    // Slider de Opacidad compacto estilo Figma aislado del Drag & Drop
    const slider = row.querySelector(".layer-opacity-slider");
    if (slider) {
      const pctLabel = row.querySelector(".lr-op-val");
      ["mousedown", "pointerdown", "touchstart", "click"].forEach((evName) => {
        slider.addEventListener(evName, (ev) => {
          ev.stopPropagation();
          row.draggable = false;
        });
      });
      slider.addEventListener("dragstart", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
      });
      slider.addEventListener("input", (ev) => {
        ev.stopPropagation();
        const val = Number(slider.value);
        layer.opacity = val;
        if (pctLabel) pctLabel.textContent = `${val}%`;
        renderMarginNotes();
        scheduleProjectSave();
      });
    }

    // Drag & Drop activado desde el grip (o fila cuando no es el slider)
    const grip = row.querySelector(".drag-grip");
    if (!layer.is_base && grip) {
      grip.addEventListener("mousedown", () => {
        row.draggable = true;
      });
      row.addEventListener("mouseup", () => {
        row.draggable = false;
      });
      row.addEventListener("dragstart", (e) => {
        if (!row.draggable) {
          e.preventDefault();
          return;
        }
        state.ui.draggedLayerId = layer.id;
        row.classList.add("dragging");
        e.dataTransfer.effectAllowed = "copyMove";
        e.dataTransfer.setData("application/x-strata-layer", layer.id);
      });
      row.addEventListener("dragend", () => {
        row.draggable = false;
        row.classList.remove("dragging");
        state.ui.draggedLayerId = null;
        clearLayerDropIndicators();
        clearDropTargetHighlights();
        hideDropHint();
      });
      row.addEventListener("dragover", (e) => {
        if (!state.ui.draggedLayerId || state.ui.draggedLayerId === layer.id) return;
        e.preventDefault();
        clearLayerDropIndicators();
        const rect = row.getBoundingClientRect();
        const before = e.clientY < rect.top + rect.height / 2;
        row.classList.add(before ? "drop-before" : "drop-after");
      });
      row.addEventListener("drop", (e) => {
        const draggedId = state.ui.draggedLayerId;
        if (!draggedId || draggedId === layer.id) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = row.getBoundingClientRect();
        const before = e.clientY < rect.top + rect.height / 2;
        reorderLayersVertical(draggedId, layer.id, before);
        clearLayerDropIndicators();
      });
    }

    listEl.appendChild(row);
  });
}

function clearLayerDropIndicators() {
  document.querySelectorAll(".layer-row.drop-before, .layer-row.drop-after").forEach((el) => {
    el.classList.remove("drop-before", "drop-after");
  });
}

function reorderLayersVertical(draggedId, targetId, insertBefore) {
  const upper = getSortedLayers().filter((l) => !l.is_base);
  const fromIdx = upper.findIndex((l) => l.id === draggedId);
  const toIdx = upper.findIndex((l) => l.id === targetId);
  if (fromIdx < 0 || toIdx < 0) return;

  const [moved] = upper.splice(fromIdx, 1);
  const adjIdx = upper.findIndex((l) => l.id === targetId);
  upper.splice(insertBefore ? adjIdx : adjIdx + 1, 0, moved);

  upper.forEach((l, i) => {
    l.order = upper.length - i;
  });

  renderLayersPanel();
  renderMarginNotes();
  scheduleProjectSave();
}

function renderScrapsDrawer() {
  if (window.StrataV8?.ready) return window.StrataV8.scraps.render();
  const drawer = document.getElementById("scraps-drawer");
  const listEl = document.getElementById("scraps-list");
  const countEl = document.getElementById("scraps-count");
  if (!drawer || !listEl || !countEl) return;

  drawer.classList.toggle("collapsed", state.ui.scrapsCollapsed);
  const scraps = state.project.scraps || [];
  countEl.textContent = String(scraps.length);

  listEl.innerHTML = "";
  if (!scraps.length) {
    listEl.innerHTML = `<div class="scraps-empty">Cajón vacío. Selecciona texto y usa clic derecho → «Mandar selección a Recortes» o arrástralo aquí.</div>`;
    return;
  }

  scraps.forEach((sc) => {
    const card = document.createElement("div");
    card.className = "scrap-card";
    card.draggable = true;

    card.innerHTML = `
      <div class="sc-text"></div>
      <div class="sc-foot">
        <span>${_strataEscHtml(sc.time || "")} · ${_strataEscHtml(sc.source_layer || "Manuscrito")}</span>
        <button class="icon-btn btn-insert-scrap" title="Insertar en el cursor"><i class="ic" data-i="reply"></i></button>
        <button class="icon-btn btn-del-scrap" title="Eliminar recorte"><i class="ic" data-i="trash"></i></button>
      </div>
    `;
    card.querySelector(".sc-text").textContent = sc.text;
    injectIcons(card);

    card.addEventListener("dragstart", (e) => {
      state.ui.draggedScrapId = sc.id;
      e.dataTransfer.setData("application/x-strata-scrap", sc.id);
    });
    card.addEventListener("dragend", () => {
      state.ui.draggedScrapId = null;
    });

    card.querySelector(".btn-insert-scrap").addEventListener("click", () => {
      restoreSelection(false);
      const ed = getActiveRichEditor();
      if (ed && document.activeElement !== ed) ed.focus();
      document.execCommand("insertText", false, sc.text);
      state.project.scraps = state.project.scraps.filter((s) => s.id !== sc.id);
      renderScrapsDrawer();
      scheduleProjectSave();
    });

    card.querySelector(".btn-del-scrap").addEventListener("click", () => {
      state.project.scraps = state.project.scraps.filter((s) => s.id !== sc.id);
      renderScrapsDrawer();
      scheduleProjectSave();
    });

    listEl.appendChild(card);
  });
}

function sendSelectionToScraps() {
  hideMiniToolbar();
  restoreSelection(true);
  const sel = window.getSelection();
  const text = sel ? sel.toString().trim() : "";
  if (!text) {
    showToast("Selecciona primero un fragmento de texto");
    return;
  }
  const layer = getActiveLayer();
  state.project.scraps.unshift({
    id: uid("scrap"),
    text,
    time: nowHHMM(),
    source_layer: layer ? layer.name : "Capa Base"
  });
  document.execCommand("delete");
  state.config.panels.scraps = true;
  state.ui.scrapsCollapsed = false;
  renderTopChrome();
  renderScrapsDrawer();
  scheduleProjectSave();
  showToast("Fragmento guardado en Recortes");
}

function renderSheetTabs() {
  const bar = document.getElementById("sheet-tabs");
  if (!bar) return;
  bar.innerHTML = "";

  const sheets = state.project.document.sheets || [];
  const activeId = getActiveSheet().id;

  sheets.forEach((sheet) => {
    const tab = document.createElement("button");
    tab.className = `sheet-tab ${sheet.id === activeId ? "active" : ""}`.trim();
    tab.dataset.sheetId = sheet.id;
    const label = document.createElement("span");
    label.textContent = sheet.title;
    tab.appendChild(label);
    tab.draggable = true;
    tab.addEventListener("dragstart", (e) => {
      if (tab.querySelector("input")) { e.preventDefault(); return; }
      state.ui.draggedSheetId = sheet.id;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("application/x-strata-sheet", sheet.id);
      tab.classList.add("dragging");
    });
    tab.addEventListener("dragover", (e) => {
      if (!state.ui.draggedSheetId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      bar.querySelectorAll(".drop-before, .drop-after").forEach((el) => el.classList.remove("drop-before", "drop-after"));
      const rect = tab.getBoundingClientRect();
      tab.classList.add(e.clientX < rect.left + rect.width / 2 ? "drop-before" : "drop-after");
      const bounds = bar.getBoundingClientRect();
      if (e.clientX > bounds.right - 35) bar.scrollLeft += 24;
      if (e.clientX < bounds.left + 35) bar.scrollLeft -= 24;
    });
    tab.addEventListener("dragleave", () => tab.classList.remove("drop-before", "drop-after"));
    tab.addEventListener("drop", (e) => {
      if (!state.ui.draggedSheetId) return;
      e.preventDefault();
      const rect = tab.getBoundingClientRect();
      reorderSheets(state.ui.draggedSheetId, sheet.id, e.clientX < rect.left + rect.width / 2);
      state.ui.draggedSheetId = null;
      renderSheetTabs();
    });
    tab.addEventListener("dragend", () => {
      state.ui.draggedSheetId = null;
      bar.querySelectorAll(".sheet-tab").forEach((el) => el.classList.remove("dragging", "drop-before", "drop-after"));
    });

    tab.addEventListener("click", () => {
      if (sheet.id === state.project.document.active_sheet_id) return;
      syncDOMPagesToState();
      state.project.document.active_sheet_id = sheet.id;
      state.ui.activePageIndex = 0;
      const nextLayers = getSheetLayers(sheet);
      if (state.ui.parallelLayerId && !nextLayers.some((l) => l.id === state.ui.parallelLayerId && !l.is_base)) {
        state.ui.parallelLayerId = null;
      }
      renderAll(true);
      scheduleProjectSave();
    });

    tab.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      startInlineTabRename(sheet, tab);
    });

    tab.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      openSheetTabContextMenu(e.clientX, e.clientY, sheet, tab);
    });

    bar.appendChild(tab);
  });

  const addBtn = document.createElement("button");
  addBtn.className = "tab-add";
  addBtn.title = "Nuevo capítulo / hoja (con sus propias capas independientes)";
  addBtn.innerHTML = `<i class="ic" data-i="plus"></i>`;
  injectIcons(addBtn);
  addBtn.addEventListener("click", () => {
    syncDOMPagesToState();
    const nextNum = sheets.length + 1;
    const newSheet = {
      id: uid("sheet"),
      title: `Capítulo ${nextNum}`,
      active_layer_id: "layer_base",
      pages: [`<h2>Capítulo ${nextNum}</h2><p data-pid="${uid("p")}"><br></p>`],
      layers: createDefaultSheetLayers()
    };
    sheets.push(newSheet);
    state.project.document.active_sheet_id = newSheet.id;
    state.ui.activePageIndex = 0;
    state.ui.parallelLayerId = null;
    renderAll(true);
    scheduleProjectSave();
    showToast(`Creado «${newSheet.title}» con capas independientes`);
  });
  bar.appendChild(addBtn);
}

function startInlineTabRename(sheet, tabEl) {
  tabEl.draggable = false;
  const input = document.createElement("input");
  input.type = "text";
  input.value = sheet.title;
  tabEl.innerHTML = "";
  tabEl.appendChild(input);
  input.focus();
  input.select();

  const finish = () => {
    const val = input.value.trim();
    if (val) sheet.title = val;
    renderSheetTabs();
    renderLayersPanel();
    renderPagesStack();
    scheduleProjectSave();
  };
  input.addEventListener("blur", finish);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") input.blur();
    if (e.key === "Escape") {
      input.value = sheet.title;
      input.blur();
    }
  });
}

function updateStatusBar() {
  const statusEl = document.getElementById("status");
  if (!statusEl) return;
  const sheet = getActiveSheet();
  const tmp = document.createElement("div");
  tmp.innerHTML = (sheet.pages || []).join(" ");
  const text = (tmp.textContent || "").trim();
  const words = text ? text.split(/\s+/).length : 0;
  const chars = text.length;
  const pagesCount = (sheet.pages || []).length;
  const layer = getActiveLayer();

  statusEl.innerHTML = `
    <span><b>${words}</b> palabras</span>
    <span><b>${pagesCount}</b> páginas</span>
  `;
}

function reorderSheets(draggedId, targetId, before) {
  if (draggedId === targetId) return;
  const sheets = state.project.document.sheets;
  const moving = sheets.find((sheet) => sheet.id === draggedId);
  if (!moving || !sheets.some((sheet) => sheet.id === targetId)) return;
  syncDOMPagesToState();
  const reordered = sheets.filter((sheet) => sheet.id !== draggedId);
  const at = reordered.findIndex((sheet) => sheet.id === targetId);
  reordered.splice(at + (before ? 0 : 1), 0, moving);
  state.project.document.sheets = reordered;
  renderSheetTabs();
  if (state.config.page.view_mode === "corkboard") renderCorkboardView();
  scheduleProjectSave();
}

/* ==========================================================================
   14. MENÚ DE CLIC DERECHO PROPIO (EDITOR Y PESTAÑAS DE CAPÍTULOS)
   ========================================================================== */
function openCustomContextMenu(x, y, items) {
  const menu = document.getElementById("ctx-menu");
  if (!menu) return;
  menu.innerHTML = "";

  items.forEach((it) => {
    if (it.sep) {
      const s = document.createElement("div");
      s.className = "menu-sep";
      menu.appendChild(s);
      return;
    }
    const btn = document.createElement("button");
    if (it.danger) btn.classList.add("danger");
    if (it.disabled) btn.disabled = true;
    btn.innerHTML = `<i class="ic" data-i="${it.icon || "fileText"}"></i><span>${it.label}</span>${it.kbd ? `<kbd>${it.kbd}</kbd>` : ""}`;
    injectIcons(btn);
    btn.addEventListener("click", () => {
      menu.classList.remove("open");
      if (!it.disabled && it.action) it.action();
    });
    menu.appendChild(btn);
  });

  menu.classList.add("open");
  const mw = menu.offsetWidth || 260;
  const mh = menu.offsetHeight || 220;
  menu.style.left = `${Math.min(window.innerWidth - mw - 10, Math.max(10, x))}px`;
  menu.style.top = `${Math.min(window.innerHeight - mh - 10, Math.max(10, y))}px`;
}

function openEditorContextMenu(e) {
  if (window.StrataV8?.contextMenu(e)) return;
  e.preventDefault();
  captureSelectionAndSyncToolbar(false);
  const selText = savedSelectionRange && !savedSelectionRange.collapsed ? savedSelectionRange.toString().trim() : "";

  openCustomContextMenu(e.clientX, e.clientY, [
    { label: "Cortar", icon: "scissors", kbd: "Ctrl+X", disabled: !selText, action: () => executeRibbonCommand("cut") },
    { label: "Copiar", icon: "copy", kbd: "Ctrl+C", disabled: !selText, action: () => executeRibbonCommand("copy") },
    { label: "Pegar sin formato", icon: "clipboardType", kbd: state.config.shortcuts.paste_plain, action: () => executeRibbonCommand("paste-plain") },
    { sep: true },
    {
      label: "+ Crear Ficha en Wiki con selección",
      icon: "book",
      disabled: !selText,
      action: () => openFichaModal(null, selText.slice(0, 60))
    },
    {
      label: "+ Anclar Nota de Capa aquí",
      icon: "messagePlus",
      kbd: state.config.shortcuts.add_note,
      action: () => createMarginNoteAtSelection()
    },
    {
      label: "Mandar selección a Recortes",
      icon: "inbox",
      kbd: state.config.shortcuts.send_scrap,
      disabled: !selText,
      action: () => sendSelectionToScraps()
    }
  ]);
}

function openSheetTabContextMenu(x, y, sheet, tabEl) {
  const sheets = state.project.document.sheets || [];
  openCustomContextMenu(x, y, [
    { label: "Renombrar capítulo", icon: "edit", action: () => startInlineTabRename(sheet, tabEl) },
    {
      label: "Duplicar capítulo",
      icon: "duplicate",
      action: () => {
        syncDOMPagesToState();
        const newSheetId = uid("sheet");
        const clonedLayers = JSON.parse(JSON.stringify(getSheetLayers(sheet))).map((l) => ({
          ...l,
          id: l.is_base ? "layer_base" : uid("layer"),
          annotations: (l.annotations || []).map((a) => ({ ...a, id: uid("ann"), sheet_id: newSheetId }))
        }));
        const copy = {
          id: newSheetId,
          title: `${sheet.title} (Copia)`,
          active_layer_id: "layer_base",
          pages: window.StrataV8 ? StrataV8.cloneSheetContent(sheet, clonedLayers) : [...(sheet.pages || ["<p><br></p>"])],
          layers: clonedLayers
        };
        const idx = sheets.findIndex((s) => s.id === sheet.id);
        sheets.splice(idx + 1, 0, copy);
        state.project.document.active_sheet_id = copy.id;
        state.ui.parallelLayerId = null;
        renderAll(true);
        scheduleProjectSave();
      }
    },
    { sep: true },
    {
      label: "Eliminar capítulo",
      icon: "trash",
      danger: true,
      disabled: sheets.length <= 1,
      action: () => {
        if (sheets.length <= 1) return;
        const idx = sheets.findIndex((s) => s.id === sheet.id);
        sheets.splice(idx, 1);
        if (state.project.document.active_sheet_id === sheet.id) {
          state.project.document.active_sheet_id = sheets[Math.max(0, idx - 1)].id;
        }
        state.ui.parallelLayerId = null;
        renderAll(true);
        scheduleProjectSave();
      }
    }
  ]);
}

/* ==========================================================================
   15. POPOVERS (PALETA DE COLORES Y LISTA DE TAMAÑOS)
   ========================================================================== */
function populateFontSelects() {
  document.getElementById("set-font").innerHTML = FONTS.map((f) => `<option value="${f.value}" style="font-family:'${f.value}'">${f.label}</option>`).join("");
  const menu = document.createElement("div");
  menu.id = "pop-font";
  menu.className = "font-menu";
  menu.setAttribute("role", "listbox");
  menu.setAttribute("aria-label", "Fuente");
  document.body.appendChild(menu);
  let trigger = null;
  FONTS.forEach((font) => {
    const option = document.createElement("button");
    option.type = "button";
    option.setAttribute("role", "option");
    option.style.fontFamily = `"${font.value}"`;
    option.textContent = font.label;
    option.dataset.font = font.value;
    option.addEventListener("mousedown", (e) => e.preventDefault());
    option.addEventListener("click", () => {
      closeFontMenu();
      applyFontFamilyToSelection(font.value);
    });
    menu.appendChild(option);
  });
  ["rb-font", "mt-font"].forEach((id) => {
    const button = document.getElementById(id);
    button.addEventListener("mousedown", (e) => {
      captureSelectionAndSyncToolbar(false);
      e.preventDefault();
    });
    button.addEventListener("click", (e) => {
      const wasOpen = menu.classList.contains("open") && trigger === button;
      closeAllMenusAndPopovers();
      if (wasOpen) return;
      trigger = button;
      const rect = button.getBoundingClientRect();
      menu.style.left = `${Math.min(rect.left, window.innerWidth - 250)}px`;
      menu.style.top = `${Math.min(rect.bottom + 4, window.innerHeight - 300)}px`;
      menu.classList.add("open");
      button.setAttribute("aria-expanded", "true");
      menu.querySelectorAll("button").forEach((option) => option.setAttribute("aria-selected", String(option.dataset.font === button.value)));
      const selectedOpt = menu.querySelector('[aria-selected="true"]') || menu.firstElementChild;
      if (e.detail === 0) {
        selectedOpt?.focus();
      } else {
        selectedOpt?.scrollIntoView({ block: "nearest" });
      }
    });
  });
  menu.addEventListener("keydown", (e) => {
    const options = [...menu.children];
    const index = options.indexOf(document.activeElement);
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      const next = e.key === "Home" ? 0 : e.key === "End" ? options.length - 1 : (index + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
      options[next].focus();
    } else if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") e.preventDefault();
      closeFontMenu();
      trigger?.focus();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey) {
      options.find((option) => option.textContent.toLowerCase().startsWith(e.key.toLowerCase()))?.focus();
    }
    e.stopPropagation();
  });
  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest("#pop-font, #rb-font, #mt-font")) closeFontMenu();
  });
}

function closeFontMenu() {
  document.getElementById("pop-font")?.classList.remove("open");
  ["rb-font", "mt-font"].forEach((id) => document.getElementById(id)?.setAttribute("aria-expanded", "false"));
}

function setFontControls(font) {
  ["rb-font", "mt-font"].forEach((id) => {
    const button = document.getElementById(id);
    button.value = font;
    button.textContent = font;
    button.style.fontFamily = `"${font}"`;
  });
}

function populateSizePopover() {
  const pop = document.getElementById("pop-size");
  if (!pop) return;
  pop.innerHTML = FONT_SIZES.map((sz) => `<button data-sz="${sz}">${sz}</button>`).join("");
  pop.querySelectorAll("button[data-sz]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      pop.classList.remove("open");
      applyFontSizeToSelection(btn.dataset.sz);
    });
  });
}

function openColorPalette(mode, btnEl) {
  const pop = document.getElementById("pop-palette");
  const swWrap = document.getElementById("palette-swatches");
  if (!pop || !swWrap || !btnEl) return;

  state.ui.paletteMode = mode;
  document.getElementById("palette-title").textContent = mode === "fore" ? "Color de texto" : "Color de resaltado";
  const colors = mode === "fore" ? PALETTE_COLORS : HIGHLIGHT_COLORS;

  swWrap.innerHTML = "";
  colors.forEach((col) => {
    const b = document.createElement("button");
    b.className = "swatch";
    b.style.setProperty("--c", col);
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => {
      pop.classList.remove("open");
      applyColorToSelection(mode, col);
    });
    swWrap.appendChild(b);
  });

  const rect = btnEl.getBoundingClientRect();
  pop.classList.add("open");
  pop.style.left = `${Math.min(window.innerWidth - 200, Math.max(10, rect.left))}px`;
  pop.style.top = `${rect.bottom + 6}px`;
}

function closeAllMenusAndPopovers() {
  document.getElementById("menu-file")?.classList.remove("open");
  document.getElementById("ctx-menu")?.classList.remove("open");
  document.getElementById("pop-palette")?.classList.remove("open");
  document.getElementById("pop-size")?.classList.remove("open");
  closeFontMenu();
}

/* ==========================================================================
   16. MODALES (FICHAS, CAPAS Y AJUSTES COMPLETOS CON ATAJOS INTERACTIVOS)
   ========================================================================== */
function syncModalActivity() {
  const open = !!document.querySelector('dialog[open], #modal-backdrop.open');
  document.body.classList.toggle('modal-open', open);
  window.StrataHomeEffects?.sync();
}
function openModal(modalId) {
  const bd = document.getElementById("modal-backdrop");
  bd.classList.add("open");
  bd.querySelectorAll(".modal").forEach((m) => m.classList.toggle("open", m.id === modalId));
  syncModalActivity();
}

function closeModals() {
  const bd = document.getElementById("modal-backdrop");
  bd.classList.remove("open");
  bd.querySelectorAll(".modal").forEach((m) => m.classList.remove("open"));
  syncModalActivity();
  state.ui.capturingShortcutKey = null;
}

function renderInlineSwatches(containerId, selectedColor, onSelect) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = "";
  PALETTE_COLORS.slice(0, 10).forEach((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `swatch ${c.toLowerCase() === (selectedColor || "").toLowerCase() ? "on" : ""}`;
    b.style.setProperty("--c", c);
    b.addEventListener("click", () => {
      onSelect(c);
      renderInlineSwatches(containerId, c, onSelect);
    });
    el.appendChild(b);
  });
}

function openFichaModal(fichaId = null, prefillName = "") {
  state.ui.editingFichaId = fichaId;
  const ficha = state.project.fichas.find((f) => f.id === fichaId);
  document.getElementById("ficha-modal-title").textContent = ficha ? "Editar ficha / fuente" : "Nueva ficha / fuente";
  document.getElementById("ficha-name").value = ficha ? ficha.name : prefillName;
  document.getElementById("ficha-category").value = ficha ? ficha.category : "Fuentes";
  document.getElementById("ficha-desc").value = ficha ? ficha.description : "";
  document.getElementById("ficha-delete").style.visibility = ficha ? "visible" : "hidden";

  // Poblar sugerencias de categorías
  const catList = document.getElementById("ficha-cat-list");
  if (catList) {
    const cats = new Set([
      "Fuentes",
      "Datos",
      "Conceptos",
      "Hallazgos",
      "Personajes",
      "Lugares",
      "Objetos",
      ...(state.project.fichas || []).map((x) => x.category || "General")
    ]);
    catList.innerHTML = [...cats].map((c) => `<option value="${c}"></option>`).join("");
  }

  state.ui.selectedFichaColor = ficha ? ficha.color : "#6889B5";
  renderInlineSwatches("ficha-colors", state.ui.selectedFichaColor, (c) => {
    state.ui.selectedFichaColor = c;
  });

  // Avatar / imagen redondeada
  state.ui.fichaAvatarDataUrl = ficha && ficha.image ? ficha.image : "";
  renderFichaAvatarInModal();

  // Propiedades estructuradas (Fuente, Fecha, Métrica, Rol...)
  const existingProps =
    ficha && Array.isArray(ficha.properties) && ficha.properties.length
      ? ficha.properties.map((p) => ({ key: p.key || "", value: p.value || "" }))
      : [
          { key: "Fuente / Autor", value: "" },
          { key: "Fecha / Año", value: "" }
        ];
  state.ui.fichaPropsDraft = existingProps;
  renderFichaPropsEditor();

  openModal("modal-ficha");
  window.StrataV8?.fichaModal(ficha);
  setTimeout(() => document.getElementById("ficha-name").focus(), 30);
}

function renderFichaAvatarInModal() {
  const prev = document.getElementById("ficha-avatar-preview");
  const ph = document.getElementById("ficha-avatar-placeholder");
  const clearBtn = document.getElementById("btn-ficha-avatar-clear");
  const hasImg = Boolean(state.ui.fichaAvatarDataUrl);

  if (prev) {
    prev.src = hasImg ? state.ui.fichaAvatarDataUrl : "";
    prev.hidden = !hasImg;
  }
  if (ph) ph.hidden = hasImg;
  if (clearBtn) clearBtn.hidden = !hasImg;
}

function renderFichaPropsEditor() {
  const wrap = document.getElementById("ficha-props-editor");
  if (!wrap) return;
  wrap.innerHTML = "";

  const list = state.ui.fichaPropsDraft || [];
  list.forEach((prop, idx) => {
    const row = document.createElement("div");
    row.className = "ficha-prop-edit-row";
    row.innerHTML = `
      <input type="text" class="s-input prop-key-in" placeholder="Campo (ej. Fuente, Fecha, Métrica)" />
      <input type="text" class="s-input prop-val-in" placeholder="Valor (ej. Archivo Nacional, 2026, 94%)" />
      <button type="button" class="icon-btn prop-del-btn" title="Quitar campo"><i class="ic" data-i="x"></i></button>
    `;
    injectIcons(row);
    const keyIn = row.querySelector(".prop-key-in");
    const valIn = row.querySelector(".prop-val-in");
    keyIn.value = prop.key || "";
    valIn.value = prop.value || "";

    keyIn.addEventListener("input", () => {
      prop.key = keyIn.value;
    });
    valIn.addEventListener("input", () => {
      prop.value = valIn.value;
    });
    row.querySelector(".prop-del-btn").addEventListener("click", () => {
      state.ui.fichaPropsDraft.splice(idx, 1);
      renderFichaPropsEditor();
    });
    wrap.appendChild(row);
  });
}

function saveFichaModal() {
  const name = document.getElementById("ficha-name").value.trim();
  if (!name) return;
  const category = document.getElementById("ficha-category").value.trim() || "General";
  const description = document.getElementById("ficha-desc").value.trim();
  const color = state.ui.selectedFichaColor || "#6889B5";
  const image = state.ui.fichaAvatarDataUrl || "";
  const card_view = document.getElementById("ficha-card-view")?.value || "portrait";
  const properties = (state.ui.fichaPropsDraft || [])
    .map((p) => ({ key: String(p.key || "").trim(), value: String(p.value || "").trim() }))
    .filter((p) => p.key || p.value);

  if (state.ui.editingFichaId) {
    const f = state.project.fichas.find((x) => x.id === state.ui.editingFichaId);
    if (f) Object.assign(f, { name, category, description, color, image, properties, card_view });
  } else {
    state.project.fichas.push({
      id: uid("ficha"),
      name,
      category,
      description,
      color,
      image,
      properties
      , card_view
    });
  }

  closeModals();
  document.querySelectorAll("#pages-stack .page-editor").forEach((ed) => syncFichaHighlights(ed, false));
  renderWikiPanel();
  window.StrataPlanning?.refresh();
  scheduleProjectSave();
}

function openInputDialog(title, text, defaultValue = "", onConfirm = null) {
  const titleEl = document.getElementById("dialog-title");
  const textEl = document.getElementById("dialog-text");
  const inputEl = document.getElementById("dialog-input");
  const okBtn = document.getElementById("dialog-ok");
  const cancelBtn = document.getElementById("dialog-cancel");
  if (!titleEl || !inputEl || !okBtn || !cancelBtn) return;

  titleEl.textContent = title || "Entrada";
  if (textEl) textEl.textContent = text || "";
  inputEl.style.display = "block";
  inputEl.value = defaultValue || "";

  const finish = (accepted) => {
    const val = inputEl.value;
    closeModals();
    if (accepted && onConfirm) onConfirm(val);
  };

  okBtn.onclick = () => finish(true);
  cancelBtn.onclick = () => finish(false);
  inputEl.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      finish(true);
    }
  };

  openModal("modal-dialog");
  setTimeout(() => {
    inputEl.focus();
    inputEl.select();
  }, 30);
}

/* ==========================================================================
   16-B. HERRAMIENTAS DE INVESTIGACIÓN: CITAS / NOTAS AL PIE [1] Y TABLAS
   ========================================================================== */
function openCitationModal(prefillFichaId = null) {
  hideMiniToolbar();
  const selEl = document.getElementById("cit-ficha-select");
  const textEl = document.getElementById("cit-text");
  const locEl = document.getElementById("cit-locator");
  if (!selEl || !textEl || !locEl) return;

  const fichas = state.project.fichas || [];
  selEl.innerHTML =
    `<option value="">— Escribir referencia manual —</option>` +
    fichas.map((f) => `<option value="${f.id}">${f.name} (${f.category || "Ficha"})</option>`).join("");

  locEl.value = "";
  textEl.value = "";

  if (prefillFichaId && fichas.some((f) => f.id === prefillFichaId)) {
    selEl.value = prefillFichaId;
    fillCitationFromFicha(prefillFichaId);
  } else {
    selEl.value = "";
  }

  openModal("modal-citation");
  setTimeout(() => textEl.focus(), 30);
}

function fillCitationFromFicha(fichaId) {
  const textEl = document.getElementById("cit-text");
  if (!textEl) return;
  const f = (state.project.fichas || []).find((x) => x.id === fichaId);
  if (!f) return;

  const props = fichaProps(f);
  const propMap = {};
  props.forEach((p) => {
    propMap[(p.key || "").toLowerCase()] = p.value;
  });

  const fuente =
    propMap["fuente"] ||
    propMap["autor"] ||
    propMap["fuente / autor"] ||
    propMap["institución"] ||
    f.name;
  const fecha = propMap["fecha"] || propMap["año"] || propMap["fecha / año"] || new Date().getFullYear();
  const extra = f.description ? ` ${f.description}` : "";
  textEl.value = `${fuente} (${fecha}). ${f.name}.${extra}`.trim();
}

function insertCitationOrFootnote() {
  const selEl = document.getElementById("cit-ficha-select");
  const textEl = document.getElementById("cit-text");
  const locEl = document.getElementById("cit-locator");
  const activeModeBtn = document.querySelector("#cit-mode-seg button.active");
  const mode = activeModeBtn ? activeModeBtn.dataset.citMode : "footnote";

  let refText = (textEl?.value || "").trim();
  const locator = (locEl?.value || "").trim();
  const fichaId = selEl?.value || "";
  const ficha = (state.project.fichas || []).find((x) => x.id === fichaId);

  if (!refText && ficha) {
    fillCitationFromFicha(ficha.id);
    refText = (textEl?.value || "").trim();
  }
  if (!refText) {
    showToast("Escribe o selecciona una referencia para insertar");
    return;
  }
  if (locator) {
    refText = `${refText.replace(/\.$/, "")}, ${locator}.`;
  }

  closeModals();
  restoreSelection(false);
  const ed = getActiveRichEditor();
  if (!ed) return;
  if (document.activeElement !== ed) ed.focus();

  if (mode === "inline") {
    let inlineStr = `(${refText})`;
    if (ficha) {
      const props = fichaProps(ficha);
      const yearProp = props.find((p) => /año|fecha/i.test(p.key || ""));
      const year = yearProp ? yearProp.value : new Date().getFullYear();
      inlineStr = `(${ficha.name}, ${year}${locator ? `, ${locator}` : ""})`;
    }
    document.execCommand("insertText", false, ` ${inlineStr} `);
  } else {
    const existingRefs = ed.querySelectorAll("sup.footnote-ref");
    const nextNum = existingRefs.length + 1;
    const supHtml = `<sup class="footnote-ref" data-fn="${nextNum}" contenteditable="false" title="${refText.replace(/"/g, "&quot;")}">[${nextNum}]</sup>&nbsp;`;
    document.execCommand("insertHTML", false, supHtml);

    let fnSec = ed.querySelector(".footnotes-section");
    if (!fnSec) {
      fnSec = document.createElement("div");
      fnSec.className = "footnotes-section";
      fnSec.innerHTML = `<hr class="footnotes-divider" /><div class="footnotes-title">Notas y Referencias</div>`;
      ed.appendChild(fnSec);
    }
    const item = document.createElement("div");
    item.className = "footnote-item";
    item.innerHTML = `<b>[${nextNum}]</b> <span></span>`;
    item.querySelector("span").textContent = refText;
    fnSec.appendChild(item);
    renumberFootnotesInEditor(ed);
  }

  ensureParagraphIds(ed);
  syncFichaHighlights(ed, false);
  syncDOMPagesToState();
  scheduleProjectSave();
  showToast(mode === "inline" ? "Cita en línea insertada" : "Nota al pie numerada insertada");
}

function renumberFootnotesInEditor(editorEl) {
  if (!editorEl) return;
  const sups = editorEl.querySelectorAll("sup.footnote-ref");
  sups.forEach((s, idx) => {
    const n = idx + 1;
    s.dataset.fn = String(n);
    s.textContent = `[${n}]`;
  });
  const items = editorEl.querySelectorAll(".footnotes-section .footnote-item");
  items.forEach((it, idx) => {
    const b = it.querySelector("b");
    if (b) b.textContent = `[${idx + 1}]`;
  });
}

function openTableModal() {
  hideMiniToolbar();
  document.getElementById("tbl-cols").value = "3";
  document.getElementById("tbl-rows").value = "3";
  document.getElementById("tbl-headers").value = "";
  openModal("modal-table");
  setTimeout(() => document.getElementById("tbl-headers").focus(), 30);
}

function insertStrataTable() {
  const cols = Math.max(1, Math.min(10, parseInt(document.getElementById("tbl-cols").value, 10) || 3));
  const rows = Math.max(1, Math.min(30, parseInt(document.getElementById("tbl-rows").value, 10) || 3));
  const rawHeaders = (document.getElementById("tbl-headers").value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  closeModals();
  restoreSelection(false);
  const ed = getActiveRichEditor();
  if (!ed) return;
  if (document.activeElement !== ed) ed.focus();

  let ths = "";
  for (let c = 0; c < cols; c++) {
    const label = rawHeaders[c] || `Columna ${c + 1}`;
    ths += `<th>${label}</th>`;
  }

  let trs = "";
  for (let r = 0; r < rows; r++) {
    let tds = "";
    for (let c = 0; c < cols; c++) {
      tds += `<td>Dato</td>`;
    }
    trs += `<tr>${tds}</tr>`;
  }

  const tableHtml = `
    <table class="strata-table">
      <thead><tr>${ths}</tr></thead>
      <tbody>${trs}</tbody>
    </table>
    <p data-pid="${uid("p")}"><br></p>
  `;

  document.execCommand("insertHTML", false, tableHtml);
  ensureParagraphIds(ed);
  syncDOMPagesToState();
  scheduleProjectSave();
  showToast("Tabla de estudio insertada");
}

function selectTableCell(cellEl) {
  state.ui.activeTableCell = cellEl;
  updateTableToolbarPosition();
}

function hideTableToolbar() {
  state.ui.activeTableCell = null;
  const bar = document.getElementById("table-toolbar");
  if (bar) bar.hidden = true;
}

function updateTableToolbarPosition() {
  const bar = document.getElementById("table-toolbar");
  const cell = state.ui.activeTableCell;
  if (!bar || !cell || !document.body.contains(cell)) {
    hideTableToolbar();
    return;
  }
  const table = cell.closest("table.strata-table");
  if (!table) {
    hideTableToolbar();
    return;
  }
  const rect = table.getBoundingClientRect();
  bar.hidden = false;
  const bw = bar.offsetWidth || 340;
  const left = Math.max(12, Math.min(window.innerWidth - bw - 12, rect.left));
  const top = Math.max(52, rect.top - 40);
  bar.style.left = `${Math.round(left)}px`;
  bar.style.top = `${Math.round(top)}px`;
}

function setupTableToolbarEvents() {
  const bar = document.getElementById("table-toolbar");
  if (!bar) return;

  bar.querySelectorAll("button[data-tbl]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      const cell = state.ui.activeTableCell;
      if (!cell || !document.body.contains(cell)) return;
      const table = cell.closest("table.strata-table");
      const row = cell.closest("tr");
      if (!table || !row) return;

      const act = btn.dataset.tbl;
      const colIdx = [...row.children].indexOf(cell);
      const colsCount = row.children.length;

      if (act === "add-row") {
        const tbody = table.querySelector("tbody") || table;
        const newTr = document.createElement("tr");
        for (let i = 0; i < colsCount; i++) {
          const td = document.createElement("td");
          td.textContent = "Dato";
          newTr.appendChild(td);
        }
        if (row.parentElement.tagName === "THEAD") {
          tbody.prepend(newTr);
        } else {
          row.after(newTr);
        }
      } else if (act === "add-col") {
        table.querySelectorAll("tr").forEach((tr) => {
          const isHead = tr.parentElement.tagName === "THEAD";
          const el = document.createElement(isHead ? "th" : "td");
          el.textContent = isHead ? "Columna" : "Dato";
          const ref = tr.children[Math.max(0, colIdx)];
          if (ref) ref.after(el);
          else tr.appendChild(el);
        });
      } else if (act === "del-row") {
        const allRows = table.querySelectorAll("tbody tr");
        if (row.parentElement.tagName === "TBODY" && allRows.length > 1) {
          row.remove();
          hideTableToolbar();
        } else {
          showToast("La tabla debe conservar al menos una fila de datos");
        }
      } else if (act === "del-col") {
        if (colsCount <= 1) {
          showToast("La tabla debe conservar al menos una columna");
        } else {
          table.querySelectorAll("tr").forEach((tr) => {
            if (tr.children[colIdx]) tr.children[colIdx].remove();
          });
          hideTableToolbar();
        }
      } else if (act === "delete-table") {
        table.remove();
        hideTableToolbar();
      }

      updateTableToolbarPosition();
      syncDOMPagesToState();
      scheduleProjectSave();
    });
  });
}

function openLayerModal(layerId = null) {
  state.ui.editingLayerId = layerId;
  const sheet = getActiveSheet();
  const layer = getSheetLayers(sheet).find((l) => l.id === layerId);
  document.getElementById("layer-modal-title").textContent = layer
    ? `Editar capa (${sheet.title})`
    : `Nueva capa en ${sheet.title}`;
  document.getElementById("layer-name").value = layer ? layer.name : "";
  document.getElementById("layer-desc").value = layer ? layer.description || "" : "";
  document.getElementById("layer-delete").style.visibility = layer && !layer.is_base ? "visible" : "hidden";

  state.ui.selectedLayerColor = layer ? layer.color : "#C98F45";
  renderInlineSwatches("layer-colors", state.ui.selectedLayerColor, (c) => {
    state.ui.selectedLayerColor = c;
  });

  window.Strata95?.layerForm(layer);
  openModal("modal-layer");
  setTimeout(() => document.getElementById("layer-name").focus(), 30);
}

function saveLayerModal() {
  const name = document.getElementById("layer-name").value.trim();
  if (!name) return;
  const description = document.getElementById("layer-desc").value.trim();
  const color = state.ui.selectedLayerColor || "#C98F45";
  const layers = getSheetLayers();

  if (state.ui.editingLayerId) {
    const l = layers.find((x) => x.id === state.ui.editingLayerId);
    if (l) Object.assign(l, { name, description, color, mode: document.getElementById("layer-mode")?.value || "margin", category: document.getElementById("layer-category")?.value.trim() || "General" });
  } else {
    const maxOrder = Math.max(0, ...layers.map((l) => l.order || 0));
    const newL = {
      id: uid("layer"),
      name,
      description,
      color,
      mode: document.getElementById("layer-mode")?.value || "margin",
      category: document.getElementById("layer-category")?.value.trim() || "General",
      visible: true,
      opacity: 100,
      is_base: false,
      order: maxOrder + 1,
      overlay_html: `<p><br></p>`,
      annotations: []
    };
    layers.push(newL);
    setActiveLayerId(newL.id);
  }

  closeModals();
  renderLayersPanel();
  renderMarginNotes();
  renderParallelPane();
  updateStatusBar();
  scheduleProjectSave();
}

function openSettingsModal() {
  syncSettingsModalUI();
  openModal("modal-settings");
}

function syncSettingsModalUI() {
  const cfg = state.config;
  document.querySelectorAll("#theme-cards .theme-card").forEach((c) => {
    c.classList.toggle("on", c.dataset.themeChoice === cfg.theme);
  });

  document.getElementById("set-font").value = cfg.editor.font_family || "Georgia";
  document.getElementById("set-font-size").value = cfg.editor.font_size || 16;
  document.getElementById("set-line-height").value = cfg.editor.line_height || 1.75;
  document.getElementById("set-file-path").value = state.meta.filePath || state.meta.fileName;

  document.querySelectorAll("#modal-settings input[type='checkbox'][data-cfg]").forEach((chk) => {
    chk.checked = Boolean(getByPath(cfg, chk.dataset.cfg));
  });

  document.querySelectorAll("#modal-settings [data-cfg-seg]").forEach((seg) => {
    const curVal = getByPath(cfg, seg.dataset.cfgSeg);
    seg.querySelectorAll("button[data-val]").forEach((b) => {
      b.classList.toggle("on", b.dataset.val === curVal);
    });
  });

  renderShortcutList();
}

function renderShortcutList() {
  const list = document.getElementById("shortcut-list");
  if (!list) return;
  list.innerHTML = "";

  Object.entries(SHORTCUT_LABELS).forEach(([key, label]) => {
    const row = document.createElement("div");
    row.className = "sc-row";
    const curCombo = state.config.shortcuts[key] || "";
    const isCap = state.ui.capturingShortcutKey === key;

    row.innerHTML = `
      <span>${label}</span>
      <button class="sc-key ${isCap ? "capturing" : ""}" data-sc-key="${key}">
        ${isCap ? "Presiona teclas…" : curCombo}
      </button>
    `;

    row.querySelector(".sc-key").addEventListener("click", () => {
      state.ui.capturingShortcutKey = state.ui.capturingShortcutKey === key ? null : key;
      renderShortcutList();
    });

    list.appendChild(row);
  });
}

/* ==========================================================================
   17. ZOOM, FOCO Y REDIMENSIONADO DE PANELES LATERALES
   ========================================================================== */
function changeZoom(delta) {
  const cur = Number(state.config.editor.zoom) || 100;
  const next = Math.max(75, Math.min(200, cur + delta));
  state.config.editor.zoom = next;
  renderTopChrome();
  renderMarginNotes();
  scheduleConfigSave();
}

function cycleFocusLevel(forceLevel = null) {
  state.config.focus_level = forceLevel !== null ? forceLevel : (state.config.focus_level + 1) % 4;
  renderTopChrome();
  renderMarginNotes();
  scheduleConfigSave();
}

function setupSplitters() {
  document.querySelectorAll(".splitter[data-split]").forEach((sp) => {
    sp.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const side = sp.dataset.split;
      sp.classList.add("dragging");
      document.body.classList.add("resizing");

      const onMove = (ev) => {
        const physicallyLeft = (side === "left") !== Boolean(state.config.custom_theme?.swapped);
        const distance = (physicallyLeft ? ev.clientX : window.innerWidth - ev.clientX) - 16;
        if (side === "left") {
          const w = Math.max(120, Math.min(window.innerWidth-280, distance));
          state.config.layout.left_width = w;
        } else {
          const w = Math.max(120, Math.min(window.innerWidth-280, distance));
          state.config.layout.right_width = w;
        }
        applyEditorTypographyVars();
        renderMarginNotes();
      };
      const onUp = () => {
        sp.classList.remove("dragging");
        document.body.classList.remove("resizing");
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        scheduleConfigSave();
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });
  });
}

/* ==========================================================================
   18. INICIALIZACIÓN DE TODOS LOS EVENTOS DE LA INTERFAZ
   ========================================================================== */
function initEventListeners() {
  window.StrataV8?.init();
  setupQuickInsert();
  setInterval(() => {
    const clock = document.getElementById('session-clock');
    const text = StrataI18n.t(`⏱ ${Math.floor((performance.now() - sessionStartedAt) / 60000)} min en sesión`);
    if (clock.textContent !== text) clock.textContent = text;
  }, 1000);
  setupFichaHoverCard();
  setupImageResizerEvents();
  setupTableToolbarEvents();
  setupSplitters();

  // Arrastre de ventana Frameless desde la barra superior (bloqueado en pantalla completa fija)
  const tbDrag = document.getElementById("tb-drag");
  const titlebar = document.getElementById("titlebar");
  const isStrataFullscreen = () =>
    document.body.classList.contains("is-fullscreen") ||
    document.documentElement.classList.contains("is-fullscreen") ||
    Boolean(window.Strata10?.isFullscreen?.());
  titlebar.addEventListener("mousedown", (e) => {
    if (e.target.closest("button, input, select, .dropdown-menu, .brand")) return;
    if (isStrataFullscreen()) return;
    if (e.detail === 2) {
      apiPost("/api/window/maximize", {});
      return;
    }
    if (pyBridge && pyBridge.startWindowDrag) {
      pyBridge.startWindowDrag();
    } else {
      apiPost("/api/window/drag", {});
    }
  });
  if (tbDrag) {
    tbDrag.addEventListener("dblclick", () => {
      if (isStrataFullscreen()) return;
      apiPost("/api/window/maximize", {});
    });
  }

  // Botones de ventana (Minimizar, Maximizar, Cerrar)
  document.getElementById("win-min").addEventListener("click", () => apiPost("/api/window/minimize", {}));
  document.getElementById("win-max").addEventListener("click", () => apiPost("/api/window/maximize", {}));
  document.getElementById("win-close").addEventListener("click", () => handleFileAction("quit"));

  // Menú Archivo
  const btnFile = document.getElementById("btn-file-menu");
  const menuFile = document.getElementById("menu-file");
  btnFile.addEventListener("click", (e) => {
    e.stopPropagation();
    menuFile.classList.toggle("open");
  });
  document.querySelectorAll("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => handleFileAction(btn.dataset.action));
  });

  // Botón Ajustes (arriba a la izquierda junto a Archivo)
  document.getElementById("btn-settings").addEventListener("click", openSettingsModal);

  // Pantalla de Inicio / Gestor de Proyectos ("Home" — 2 Pestañas Segmentadas)
  const btnHome = document.getElementById("btn-home");
  if (btnHome) btnHome.addEventListener("click", () => openHomeScreen(true));
  const brandHome = document.getElementById("brand-home");
  if (brandHome) brandHome.addEventListener("click", () => openHomeScreen(true));
  const btnHomeResume = document.getElementById("btn-home-resume");
  if (btnHomeResume) btnHomeResume.addEventListener("click", () => closeHomeScreen());
  const btnHomeOpenPc = document.getElementById("btn-home-open-pc");
  if (btnHomeOpenPc) btnHomeOpenPc.addEventListener("click", () => handleFileAction("open"));
  document.getElementById("btn-home-import-word")?.addEventListener("click", () => handleFileAction("import-word"));
  document.getElementById("btn-home-tpl-import-word")?.addEventListener("click", () => handleFileAction("import-word"));
  document.getElementById("btn-home-new-blank")?.addEventListener("click", () => createProjectFromTemplate("blanco"));
  document.getElementById("btn-new-blank")?.addEventListener("click", () => createProjectFromTemplate("blanco"));
  const btnHomeCreateTitle = document.getElementById("btn-home-create-title");
  if (btnHomeCreateTitle) btnHomeCreateTitle.addEventListener("click", () => createProjectFromTemplate("blanco"));

  const tabRec = document.getElementById("home-tab-recent");
  if (tabRec) tabRec.addEventListener("click", () => switchHomeTab("recent"));
  const tabTpl = document.getElementById("home-tab-templates");
  if (tabTpl) tabTpl.addEventListener("click", () => switchHomeTab("templates"));

  const homeSearch = document.getElementById("home-search");
  if (homeSearch) {
    homeSearch.addEventListener("input", (e) => {
      state.ui.homeSearch = e.target.value;
      renderHomeScreen();
    });
  }
  const homeChkStartup = document.getElementById("home-chk-startup");
  if (homeChkStartup) {
    homeChkStartup.addEventListener("change", (e) => {
      state.config.show_home_on_startup = e.target.checked;
      syncSettingsModalUI();
      scheduleConfigSave();
    });
  }
  const homeNewTitle = document.getElementById("home-new-title");
  if (homeNewTitle) {
    homeNewTitle.addEventListener("input", () => updateTemplateButtonsCta());
    homeNewTitle.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        createProjectFromTemplate("blanco");
      }
    });
  }

  // Pizarra de Estructura (Corkboard)
  const btnCbNew = document.getElementById("btn-corkboard-new-sheet");
  if (btnCbNew) {
    btnCbNew.addEventListener("click", () => {
      syncDOMPagesToState();
      const sheets = state.project.document.sheets || [];
      const nextNum = sheets.length + 1;
      const newSheet = {
        id: uid("sheet"),
        title: `Sección ${nextNum}`,
        active_layer_id: "layer_base",
        pages: [`<h2>Sección ${nextNum}</h2><p data-pid="${uid("p")}"><br></p>`],
        layers: createDefaultSheetLayers()
      };
      sheets.push(newSheet);
      state.project.document.active_sheet_id = newSheet.id;
      renderCorkboardView();
      renderSheetTabs();
      scheduleProjectSave();
      showToast(`Añadida «${newSheet.title}» a la Pizarra`);
    });
  }
  const btnCbExit = document.getElementById("btn-corkboard-exit");
  if (btnCbExit) {
    btnCbExit.addEventListener("click", () => {
      state.config.page.view_mode = "pages";
      renderAll(true);
      scheduleConfigSave();
    });
  }

  // Título del documento
  const docTitle = document.getElementById("doc-title");
  docTitle.addEventListener("input", () => {
    state.project.document.title = docTitle.value;
    scheduleProjectSave();
  });

  // Interruptores individuales de paneles: [Wiki] [Capas] [Recortes] [Herramientas]
  document.querySelectorAll(".panel-toggles .toggle-chip[data-panel]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.panel;
      if (key === "toolbar") {
        if (state.config.ribbon_collapsed) {
          state.config.ribbon_collapsed = false;
          state.config.panels.toolbar = true;
        } else {
          state.config.panels.toolbar = !state.config.panels.toolbar;
        }
      } else {
        state.config.panels[key] = !state.config.panels[key];
      }
      renderTopChrome();
      renderMarginNotes();
      scheduleConfigSave();
    });
  });

  // Modo Foco y salida de Zen
  document.getElementById("btn-focus").addEventListener("click", () => cycleFocusLevel());
  document.getElementById("zen-exit").addEventListener("click", () => cycleFocusLevel(0));

  // Colapsar cinta de herramientas
  document.getElementById("btn-collapse-ribbon").addEventListener("click", () => {
    state.config.ribbon_collapsed = !state.config.ribbon_collapsed;
    renderTopChrome();
    scheduleConfigSave();
  });

  // Seguimiento global pasivo de selección dentro de .rich-editor (incluso si el drag suelta fuera de la hoja)
  document.addEventListener("selectionchange", () => {
    const active = document.activeElement;
    if (active && active.closest("#ribbon, #mini-toolbar, #pop-font, #pop-size, #pop-palette, #ctx-menu, dialog")) {
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!isNodeInRichEditor(range.commonAncestorContainer)) return;
    lastCaretRange = range.cloneRange();
    if (!range.collapsed && range.toString().length > 0) {
      savedSelectionRange = range.cloneRange();
      updateToolbarActiveStates(range);
    } else if (active && active.closest(".rich-editor")) {
      savedSelectionRange = null;
      hideMiniToolbar();
      updateToolbarActiveStates(range);
    }
  });

  document.addEventListener("mouseup", (e) => {
    if (e.target.closest("#mini-toolbar, #ribbon, #pop-font, #pop-size, #pop-palette, #ctx-menu, dialog")) return;
    setTimeout(() => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && !sel.isCollapsed && isNodeInRichEditor(sel.getRangeAt(0).commonAncestorContainer)) {
        captureSelectionAndSyncToolbar(true);
      }
    }, 12);
  });

  // Comandos de la Cinta y de la Mini-Barra Flotante (preservando selección)
  document.querySelectorAll("#ribbon [data-cmd], #mini-toolbar [data-cmd]").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => {
      captureSelectionAndSyncToolbar(false);
      e.preventDefault();
    });
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      executeRibbonCommand(btn.dataset.cmd, btn.dataset.value || null, btn);
    });
  });

  // Tamaño numérico libre en Cinta y Mini-Barra (conservando savedSelectionRange incluso al reescribir el mismo valor)
  ["rb-size", "mt-size"].forEach((id) => {
    const inp = document.getElementById(id);
    inp.addEventListener("mousedown", () => captureSelectionAndSyncToolbar(false));
    inp.addEventListener("focus", () => {
      delete inp.dataset.edited;
      inp.select();
    });
    inp.addEventListener("input", () => {
      inp.dataset.edited = "1";
    });
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        applyFontSizeToSelection(inp.value);
      } else if (e.key === "Escape") {
        e.preventDefault();
        delete inp.dataset.edited;
        restoreSelection(true);
      }
    });
    inp.addEventListener("change", () => applyFontSizeToSelection(inp.value));
    inp.addEventListener("blur", () => {
      if (inp.dataset.edited === "1") {
        applyFontSizeToSelection(inp.value);
      }
    });
  });

  // Botón desplegable de lista de tamaños
  document.querySelectorAll("[data-size-combo] .size-drop").forEach((btn) => {
    btn.addEventListener("mousedown", (e) => {
      captureSelectionAndSyncToolbar(false);
      e.preventDefault();
    });
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const pop = document.getElementById("pop-size");
      const wasOpen = pop.classList.contains("open");
      closeAllMenusAndPopovers();
      if (wasOpen) return;
      const rect = btn.parentElement.getBoundingClientRect();
      pop.classList.add("open");
      pop.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 96))}px`;
      pop.style.top = `${Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 260))}px`;
    });
  });

  // Interlineado y Zoom en la Cinta
  document.getElementById("rb-line-height").addEventListener("change", (e) => {
    state.config.editor.line_height = parseFloat(e.target.value) || 1.75;
    applyEditorTypographyVars();
    scheduleConfigSave();
  });
  document.getElementById("rb-zoom").addEventListener("change", (e) => {
    state.config.editor.zoom = parseInt(e.target.value, 10) || 100;
    applyEditorTypographyVars();
    renderMarginNotes();
    scheduleConfigSave();
  });

  // Selector Vista A4 / Continua / Pizarra en la Cinta
  document.querySelectorAll("#seg-view button[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.config.page.view_mode = btn.dataset.view;
      renderTopChrome();
      renderMarginNotes();
      scheduleConfigSave();
    });
  });

  // Botón Modo Rayos X Editorial (Toque Extra Beta 1.0)
  const xrayBtn = document.getElementById("btn-xray");
  if (xrayBtn) {
    xrayBtn.addEventListener("click", () => {
      state.config.xray_mode = !state.config.xray_mode;
      renderTopChrome();
      document.querySelectorAll("#pages-stack .page-editor").forEach((ed) => syncXRayHighlights(ed, false));
      scheduleConfigSave();
      showToast(
        state.config.xray_mode
          ? "Modo Rayos X Editorial activado (diálogos y ecos léxicos)"
          : "Modo Rayos X Editorial desactivado"
      );
    });
  }

  // Paleta de color: sin color y color personalizado
  document.getElementById("palette-none").addEventListener("click", () => {
    document.getElementById("pop-palette").classList.remove("open");
    applyColorToSelection(state.ui.paletteMode, "");
  });
  document.getElementById("palette-custom").addEventListener("input", (e) => {
    applyColorToSelection(state.ui.paletteMode, e.target.value);
  });

  // Wiki de Fichas (con Avatar redondeado y Propiedades estructuradas)
  document.getElementById("btn-new-ficha").addEventListener("click", () => openFichaModal());
  document.getElementById("ficha-search").addEventListener("input", (e) => {
    state.ui.fichaSearch = e.target.value;
    renderWikiPanel();
  });
  document.getElementById("ficha-save").addEventListener("click", saveFichaModal);
  document.getElementById("ficha-delete").addEventListener("click", () => {
    if (!state.ui.editingFichaId) return;
    state.project.fichas = state.project.fichas.filter((f) => f.id !== state.ui.editingFichaId);
    window.StrataPlanning?.prune();
    closeModals();
    document.querySelectorAll("#pages-stack .page-editor").forEach((ed) => syncFichaHighlights(ed, false));
    renderWikiPanel();
    scheduleProjectSave();
  });

  const avatarBox = document.getElementById("ficha-avatar-box");
  if (avatarBox) {
    avatarBox.addEventListener("click", async (e) => {
      if (e.target.closest("#btn-ficha-avatar-clear")) return;
      const res = await apiPost("/api/file/pick-image", {});
      if (res && res.ok && res.data_url) {
        state.ui.fichaAvatarDataUrl = res.data_url;
        renderFichaAvatarInModal();
      }
    });
  }
  const avatarClearBtn = document.getElementById("btn-ficha-avatar-clear");
  if (avatarClearBtn) {
    avatarClearBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.ui.fichaAvatarDataUrl = "";
      renderFichaAvatarInModal();
    });
  }
  const modalFichaEl = document.getElementById("modal-ficha");
  if (modalFichaEl) {
    modalFichaEl.addEventListener("paste", (e) => {
      const items = e.clipboardData?.items || [];
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          e.preventDefault();
          const blob = item.getAsFile();
          if (!blob) return;
          const reader = new FileReader();
          reader.onload = (ev) => {
            state.ui.fichaAvatarDataUrl = ev.target.result;
            renderFichaAvatarInModal();
            showToast("Imagen aplicada al avatar de la ficha");
          };
          reader.readAsDataURL(blob);
          return;
        }
      }
    });
  }
  const btnAddProp = document.getElementById("btn-ficha-add-prop");
  if (btnAddProp) {
    btnAddProp.addEventListener("click", () => {
      state.ui.fichaPropsDraft = state.ui.fichaPropsDraft || [];
      state.ui.fichaPropsDraft.push({ key: "", value: "" });
      renderFichaPropsEditor();
      const inputs = document.querySelectorAll("#ficha-props-editor .prop-key-in");
      if (inputs.length) inputs[inputs.length - 1].focus();
    });
  }

  // Modal de Citas Bibliográficas y Notas al Pie [1]
  const citSel = document.getElementById("cit-ficha-select");
  if (citSel) {
    citSel.addEventListener("change", () => {
      if (citSel.value) fillCitationFromFicha(citSel.value);
    });
  }
  document.querySelectorAll("#cit-mode-seg button[data-cit-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#cit-mode-seg button").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });
  const citInsertBtn = document.getElementById("cit-insert-btn");
  if (citInsertBtn) citInsertBtn.addEventListener("click", insertCitationOrFootnote);

  // Modal Constructor de Tablas
  const tblInsertBtn = document.getElementById("tbl-insert-btn");
  if (tblInsertBtn) tblInsertBtn.addEventListener("click", insertStrataTable);

  // Panel de Capas y Vista Paralela (Independientes por Capítulo)
  document.getElementById("btn-new-layer").addEventListener("click", () => openLayerModal());
  document.getElementById("layer-save").addEventListener("click", saveLayerModal);
  document.getElementById("layer-delete").addEventListener("click", () => {
    const id = state.ui.editingLayerId;
    if (window.StrataV8?.ready) { StrataV8.deleteLayer(id); closeModals(); return; }
    const sheet = getActiveSheet();
    const layers = getSheetLayers(sheet);
    const layer = layers.find((l) => l.id === id);
    if (!layer || layer.is_base) return;
    sheet.layers = layers.filter((l) => l.id !== id);
    if (sheet.active_layer_id === id) {
      setActiveLayerId("layer_base");
    }
    if (state.ui.parallelLayerId === id) {
      state.ui.parallelLayerId = null;
    }
    closeModals();
    renderLayersPanel();
    renderMarginNotes();
    renderParallelPane();
    updateStatusBar();
    scheduleProjectSave();
  });

  document.getElementById("btn-close-parallel").addEventListener("click", () => {
    state.ui.parallelLayerId = null;
    renderParallelPane();
    renderLayersPanel();
    renderMarginNotes();
  });

  const parallelEd = document.getElementById("parallel-editor");
  parallelEd.addEventListener("input", () => {
    const pLayer = getSheetLayers().find((l) => l.id === state.ui.parallelLayerId);
    if (pLayer) {
      pLayer.overlay_html = stripEphemeralHtml(parallelEd.innerHTML);
      syncFichaHighlights(parallelEd, true);
      scheduleProjectSave();
    }
  });
  parallelEd.addEventListener("mouseup", () => setTimeout(() => captureSelectionAndSyncToolbar(true), 10));

  // Cajón de Recortes independiente
  document.getElementById("btn-scraps-collapse").addEventListener("click", () => {
    state.ui.scrapsCollapsed = !state.ui.scrapsCollapsed;
    renderScrapsDrawer();
  });
  document.getElementById("btn-hide-scraps").addEventListener("click", () => {
    state.config.panels.scraps = false;
    renderTopChrome();
    scheduleConfigSave();
  });
  const scrapsDrawer = document.getElementById("scraps-drawer");
  scrapsDrawer.addEventListener("dragover", (e) => {
    if (state.ui.draggedSelectionText) {
      e.preventDefault();
      scrapsDrawer.classList.add("drag-over");
    }
  });
  scrapsDrawer.addEventListener("dragleave", () => scrapsDrawer.classList.remove("drag-over"));
  scrapsDrawer.addEventListener("drop", (e) => {
    scrapsDrawer.classList.remove("drag-over");
    const txt = state.ui.draggedSelectionText || e.dataTransfer?.getData("text/plain");
    if (txt && txt.trim()) {
      e.preventDefault();
      state.project.scraps.unshift({
        id: uid("scrap"),
        text: txt.trim(),
        time: nowHHMM(),
        source_layer: getActiveLayer()?.name || "Capa Base"
      });
      state.ui.draggedSelectionText = "";
      renderScrapsDrawer();
      scheduleProjectSave();
      showToast("Recorte añadido al cajón");
    }
  });

  // Scroll del editor: actualizar resizer de imagen, barra de tabla y ocultar mini-barra
  document.getElementById("editor-scroll").addEventListener("scroll", () => {
    if (selectedImageEl) updateImageResizerOverlay();
    if (state.ui.activeTableCell) updateTableToolbarPosition();
    hideMiniToolbar();
  });

  // Zoom con Ctrl + Rueda del mouse
  document.getElementById("editor-scroll").addEventListener(
    "wheel",
    (e) => {
      if (e.ctrlKey) {
        e.preventDefault();
        changeZoom(e.deltaY < 0 ? 10 : -10);
      }
    },
    { passive: false }
  );

  // Menú contextual propio en todo el programa (desactiva el nativo del navegador)
  document.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".rich-editor")) {
      openEditorContextMenu(e);
    } else if (!e.target.closest(".sheet-tab")) {
      e.preventDefault();
      closeAllMenusAndPopovers();
    }
  });

  // Cerrar menús y mini-barra al hacer clic fuera (excluyendo #pop-font, #rb-font y #mt-font para no abortar el click en opciones)
  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest("#mini-toolbar, #pop-palette, #pop-size, #pop-font, #mt-font, .rich-editor")) {
      hideMiniToolbar();
    }
    if (!e.target.closest("#table-toolbar, table.strata-table")) {
      hideTableToolbar();
    }
    if (!e.target.closest(".menu-wrap, #ctx-menu, #pop-palette, #pop-size, #pop-font, #rb-font, #mt-font, [data-size-combo], .color-btn, .rc-more-btn")) {
      closeAllMenusAndPopovers();
    }
  });

  // Modal de Ajustes: navegación por pestañas y cambios en vivo
  document.querySelectorAll("#modal-settings .snav[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll("#modal-settings .snav").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll("#modal-settings .stab").forEach((s) => s.classList.toggle("active", s.dataset.tab === tab));
    });
  });

  document.querySelectorAll("#theme-cards .theme-card[data-theme-choice]").forEach((card) => {
    card.addEventListener("click", () => {
      state.config.theme = card.dataset.themeChoice;
      state.config.editor.custom_font = false;
      syncSettingsModalUI();
      renderTopChrome();
      scheduleConfigSave();
    });
  });

  document.querySelectorAll("#modal-settings input[type='checkbox'][data-cfg]").forEach((chk) => {
    chk.addEventListener("change", () => {
      setByPath(state.config, chk.dataset.cfg, chk.checked);
      renderTopChrome();
      scheduleConfigSave();
    });
  });

  document.querySelectorAll("#modal-settings [data-cfg-seg]").forEach((seg) => {
    const path = seg.dataset.cfgSeg;
    seg.querySelectorAll("button[data-val]").forEach((b) => {
      b.addEventListener("click", () => {
        setByPath(state.config, path, b.dataset.val);
        syncSettingsModalUI();
        renderTopChrome();
        renderMarginNotes();
        scheduleConfigSave();
      });
    });
  });

  document.getElementById("set-font").addEventListener("change", (e) => {
    state.config.editor.font_family = e.target.value;
    state.config.editor.custom_font = true;
    renderTopChrome();
    scheduleConfigSave();
  });
  document.getElementById("set-font-size").addEventListener("change", (e) => {
    state.config.editor.font_size = parseFloat(e.target.value) || 16;
    renderTopChrome();
    scheduleConfigSave();
  });
  document.getElementById("set-line-height").addEventListener("change", (e) => {
    state.config.editor.line_height = parseFloat(e.target.value) || 1.75;
    renderTopChrome();
    scheduleConfigSave();
  });

  document.getElementById("btn-reset-shortcuts").addEventListener("click", () => {
    state.config.shortcuts = { ...DEFAULT_SHORTCUTS };
    renderShortcutList();
    renderTopChrome();
    scheduleConfigSave();
    showToast("Atajos restaurados");
  });

  // Botones de cerrar modales
  document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeModals));
  document.getElementById("modal-backdrop").addEventListener("mousedown", (e) => {
    if (e.target.id === "modal-backdrop") closeModals();
  });

  // Captura de atajos de teclado globales, estilo Word en editor y grabador de atajos en Ajustes
  window.addEventListener("keydown", handleWordEditorKeyDown, true);
  window.addEventListener("keydown", handleGlobalKeyDown);
  document.addEventListener("input", (ev) => {
    if (!ev.target?.closest?.(".rich-editor")) return;
    window.StrataGoals?.recordEditorChange?.();
    window.StrataPagination?.schedule?.(65);
  }, true);
}

function handleWordEditorKeyDown(e) {
  if (state.ui.homeOpen || state.ui.capturingShortcutKey) return;
  if (e.target.closest?.("dialog[open], .modal:not([hidden])")) return;
  const activeEd = e.target.closest?.(".rich-editor");
  if (!activeEd) return;

  // Tab / Shift+Tab dentro del manuscrito (sangría en listas o tabulación tipo Word sin perder foco)
  if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    e.stopPropagation();
    const sel = window.getSelection();
    const anchorEl = sel?.anchorNode
      ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement)
      : null;
    if (anchorEl?.closest?.("li")) {
      executeRibbonCommand(e.shiftKey ? "outdent" : "indent");
    } else if (!e.shiftKey) {
      document.execCommand("insertText", false, "\u00a0\u00a0\u00a0\u00a0");
      window.StrataPagination?.schedule?.(65);
    }
    return;
  }

  if (!(e.ctrlKey || e.metaKey)) return;

  const key = (e.key || "").toLowerCase();
  const code = e.code || "";
  const noShift = !e.shiftKey;
  const noAlt = !e.altKey;

  // Permitir siempre Ctrl+S (Guardar), Ctrl+Shift+S (Guardar como), Ctrl+O (Abrir), Ctrl+P (PDF)
  if (noAlt && key === "s") return;
  if (noAlt && noShift && (key === "o" || key === "p")) return;

  // Enter con Ctrl -> Salto de página manual limpio
  if (key === "enter" && noShift && noAlt) {
    e.preventDefault();
    e.stopPropagation();
    captureSelectionAndSyncToolbar(false);
    restoreSelection(false);
    document.execCommand(
      "insertHTML",
      false,
      '<div class="strata-manual-break" data-manual-break="true" contenteditable="false"></div><p><br></p>'
    );
    window.StrataPagination?.schedule?.(20, true);
    scheduleProjectSave();
    return;
  }

  // Formato rápido estilo Microsoft Word (ES + EN)
  if (noShift && noAlt) {
    if (key === "b" || key === "n") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("bold");
      return;
    }
    if (key === "i" || key === "k") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("italic");
      return;
    }
    if (key === "u") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("underline");
      return;
    }
    if (key === "z") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("undo");
      return;
    }
    if (key === "y") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("redo");
      return;
    }
    if (key === "e" || key === "t") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("justifyCenter");
      return;
    }
    if (key === "l" || key === "q") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("justifyLeft");
      return;
    }
    if (key === "r") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("justifyRight");
      return;
    }
    if (key === "j") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("justifyFull");
      return;
    }
    if (key === "h") {
      e.preventDefault(); e.stopPropagation();
      document.querySelector('[data-tip="Buscar y reemplazar"]')?.click();
      return;
    }
    if (key === " ") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("removeFormat");
      return;
    }
  }

  // Ctrl + Shift + combinación
  if (e.shiftKey && noAlt) {
    if (key === "z") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("redo");
      return;
    }
    if (key === "x") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("strikeThrough");
      return;
    }
    if (code === "Digit8" || key === "*") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("insertUnorderedList");
      return;
    }
    if (code === "Digit7" || key === "&") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("insertOrderedList");
      return;
    }
    if (key === ">" || code === "Period") {
      e.preventDefault(); e.stopPropagation();
      stepFontSize(1);
      return;
    }
    if (key === "<" || code === "Comma") {
      e.preventDefault(); e.stopPropagation();
      stepFontSize(-1);
      return;
    }
    if (key === "n") {
      e.preventDefault(); e.stopPropagation();
      handleFileAction("new");
      return;
    }
    if (key === " ") {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("removeFormat");
      return;
    }
  }

  // Ctrl + Alt + 1 / 2 / 3 / 0 -> Títulos y Normal
  if (e.altKey && noShift) {
    const headingMap = { Digit1: "h1", "1": "h1", Digit2: "h2", "2": "h2", Digit3: "h3", "3": "h3", Digit0: "p", "0": "p" };
    const blockTag = headingMap[code] || headingMap[key];
    if (blockTag) {
      e.preventDefault(); e.stopPropagation();
      captureSelectionAndSyncToolbar(false);
      executeRibbonCommand("block", blockTag);
      return;
    }
  }
}

function formatKeyEventToCombo(e) {
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return null;
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  parts.push(k);
  return parts.join("+");
}

function handleGlobalKeyDown(e) {
  if (e.defaultPrevented) return;
  if (e.target.closest?.("dialog[open]")) return;
  // Si el usuario está grabando un nuevo atajo en Ajustes -> Atajos
  if (state.ui.capturingShortcutKey) {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") {
      state.ui.capturingShortcutKey = null;
      renderShortcutList();
      return;
    }
    const combo = formatKeyEventToCombo(e);
    if (!combo) return;
    state.config.shortcuts[state.ui.capturingShortcutKey] = combo;
    state.ui.capturingShortcutKey = null;
    renderShortcutList();
    renderTopChrome();
    scheduleConfigSave();
    return;
  }

  if (e.key === "Escape") {
    if (document.getElementById("modal-backdrop").classList.contains("open")) {
      closeModals();
      return;
    }
    if (state.ui.homeOpen) {
      closeHomeScreen();
      return;
    }
    if (state.config.focus_level === 3) {
      cycleFocusLevel(0);
      return;
    }
    window.StrataEditorial?.returnToBase();
    hideMiniToolbar();
    hideTableToolbar();
    closeAllMenusAndPopovers();
    deselectImage();
    return;
  }

  const combo = formatKeyEventToCombo(e);
  if (!combo) return;
  const sc = state.config.shortcuts || {};

  if (combo === sc.save) { e.preventDefault(); handleFileAction("save"); }
  else if (combo === sc.save_as) { e.preventDefault(); handleFileAction("save-as"); }
  else if (combo === sc.open) { e.preventDefault(); handleFileAction("open"); }
  else if (combo === sc.new && !e.target.closest?.(".rich-editor")) { e.preventDefault(); handleFileAction("new"); }
  else if (combo === sc.export_pdf) { e.preventDefault(); handleFileAction("export-pdf"); }
  else if (combo === sc.focus) { e.preventDefault(); cycleFocusLevel(); }
  else if (combo === sc.toggle_wiki) { e.preventDefault(); state.config.panels.wiki = !state.config.panels.wiki; renderTopChrome(); scheduleConfigSave(); }
  else if (combo === sc.toggle_layers) { e.preventDefault(); state.config.panels.layers = !state.config.panels.layers; renderTopChrome(); scheduleConfigSave(); }
  else if (combo === sc.toggle_scraps) { e.preventDefault(); state.config.panels.scraps = !state.config.panels.scraps; renderTopChrome(); scheduleConfigSave(); }
  else if (combo === sc.toggle_toolbar) { e.preventDefault(); state.config.panels.toolbar = !state.config.panels.toolbar; renderTopChrome(); scheduleConfigSave(); }
  else if (combo === sc.add_note) { e.preventDefault(); createMarginNoteAtSelection(); }
  else if (combo === sc.new_ficha) { e.preventDefault(); openFichaModal(); }
  else if (combo === sc.send_scrap) { e.preventDefault(); sendSelectionToScraps(); }
  else if (combo === sc.scene_break) { e.preventDefault(); insertSceneDivider(); }
  else if (combo === sc.zoom_in) { e.preventDefault(); changeZoom(15); }
  else if (combo === sc.zoom_out) { e.preventDefault(); changeZoom(-15); }
  else if (combo === sc.settings) { e.preventDefault(); openSettingsModal(); }
}

function setupQuickInsert() {
  const menu = document.createElement("div");
  menu.id = "quick-insert";
  menu.className = "quick-insert";
  menu.setAttribute("role", "listbox");
  menu.setAttribute("aria-label", "Comandos y menciones");
  document.body.appendChild(menu);
  let context = null;
  let active = 0;
  let suppressInput = false;
  const normalize = (text) => String(text).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const commands = [
    { label: "Título 1", run: () => executeRibbonCommand("block", "h1") },
    { label: "Título 2", run: () => executeRibbonCommand("block", "h2") },
    { label: "Tabla", run: () => openTableModal() },
    { label: "Separador de escena", run: () => insertSceneDivider() },
    { label: "Cita al pie", run: () => {
      openCitationModal();
      document.querySelectorAll("#cit-mode-seg [data-cit-mode]").forEach((b) => b.classList.toggle("active", b.dataset.citMode === "footnote"));
    } },
    { label: "Nota de capa", run: () => createMarginNoteAtSelection() }
  ];
  function close() {
    if (context) {
      context.editor.removeAttribute("aria-activedescendant");
      context.editor.removeAttribute("aria-controls");
    }
    context = null;
    menu.classList.remove("open");
  }
  function paint() {
    menu.replaceChildren();
    context.items.forEach((item, index) => {
      const button = document.createElement("button");
      button.id = `quick-option-${index}`;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", String(index === active));
      button.textContent = item.label;
      button.addEventListener("mousedown", (e) => e.preventDefault());
      button.addEventListener("click", () => choose(index));
      menu.appendChild(button);
    });
    context.editor.setAttribute("aria-activedescendant", `quick-option-${active}`);
    menu.children[active]?.scrollIntoView({ block: "nearest" });
  }
  function choose(index) {
    if (!context || !context.range.startContainer.isConnected) { close(); return; }
    const { range, items, editor } = context;
    const item = items[index];
    suppressInput = true;
    try {
      editor.focus({ preventScroll: true });
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      close();
      // execCommand keeps deleting the trigger and inserting the result in native undo history.
      document.execCommand("insertText", false, item.ficha ? `${item.ficha.name} ` : "");
      savedSelectionRange = null;
      captureSelectionAndSyncToolbar(false);
      if (item.run) item.run();
      else syncFichaHighlights(editor, true);
      syncDOMPagesToState();
      updateStatusBar();
      scheduleProjectSave();
    } finally { suppressInput = false; }
  }
  document.addEventListener("input", (e) => {
    const editor = e.target.closest(".page-editor, #parallel-editor");
    if (suppressInput || e.isComposing || !editor) { close(); return; }
    const selection = window.getSelection();
    if (!selection?.isCollapsed || !selection.rangeCount) { close(); return; }
    const caret = selection.getRangeAt(0);
    const node = caret.startContainer;
    if (node.nodeType !== Node.TEXT_NODE || !editor.contains(node)) { close(); return; }
    const prefix = node.textContent.slice(0, caret.startOffset);
    const match = prefix.match(/(?:^|\s)([/@])([^\s/@]*)$/u);
    if (!match) { close(); return; }
    const start = caret.startOffset - match[2].length - 1;
    // Check the preceding text across inline spans too (e.g. email addresses).
    const block = node.parentElement.closest("p, h1, h2, h3, li, td, th, blockquote") || editor;
    const before = document.createRange();
    before.selectNodeContents(block);
    before.setEnd(node, start);
    if (before.toString() && !/\s$/.test(before.toString())) { close(); return; }
    const source = match[1] === "/" ? commands : state.project.fichas.map((ficha) => ({ label: ficha.name, ficha }));
    const items = source.filter((item) => normalize(item.label).includes(normalize(match[2]))).slice(0, 12);
    if (!items.length) { close(); return; }
    const range = caret.cloneRange();
    range.setStart(node, start);
    close();
    context = { range, items, editor };
    active = 0;
    editor.setAttribute("aria-controls", "quick-insert");
    menu.classList.add("open");
    paint();
    const rect = caret.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${Math.max(8, rect.bottom + menu.offsetHeight + 8 > window.innerHeight ? rect.top - menu.offsetHeight - 6 : rect.bottom + 6)}px`;
  });
  document.addEventListener("keydown", (e) => {
    if (!context || e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); e.stopPropagation();
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + context.items.length) % context.items.length;
      paint();
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault(); e.stopPropagation(); choose(active);
    } else if (e.key === "Escape") {
      e.preventDefault(); e.stopPropagation(); close();
    } else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) || e.ctrlKey || e.metaKey) close();
  }, true);
  document.addEventListener("mousedown", (e) => { if (!menu.contains(e.target)) close(); });
  document.getElementById("editor-scroll").addEventListener("scroll", close);
  window.addEventListener("resize", close);
}

document.addEventListener("DOMContentLoaded", initBridgeAndBoot);

