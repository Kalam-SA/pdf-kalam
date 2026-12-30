# Lista de cambios

Cada versión numerada tiene su `.exe` portable y, desde la 0.9.0, su `.msi`. Las mejoras van en commits separados.

## 0.9.1 (30 de diciembre de 2026)

- PDF Kalam está también en portugués de Portugal, incluidos la pantalla de carga, los avisos y el
  inicio de sesión. Se elige en Ajustes, Idioma.
- Al abrirse por primera vez usa el idioma de Windows: español, portugués o inglés. Con cualquier
  otro idioma, sale en inglés. Quien ya eligió uno en Ajustes lo conserva.
- El reconocimiento de texto (OCR) lee también portugués.
- La ventana de inicio de sesión pide el correo antes de ir al navegador, para entrar con una cuenta
  distinta de la que ya está abierta en él. Si se deja vacío, Microsoft enseña la lista de cuentas.
- Si aun así Microsoft entra con otra cuenta, avisa y, al pulsar otra vez, pide la contraseña del
  correo escrito.

## 0.9.0 (30 de diciembre de 2026)

- Hay un instalador `.msi` para todo el equipo, que puede ir en silencio desde una herramienta de
  gestión. La versión portable sigue igual.
- Instalada, los ajustes, los recientes y la sesión de cada persona van en su perfil de Windows.
- PDF Kalam sale en «Abrir con» y en las aplicaciones predeterminadas de Windows. Con
  `PREDETERMINADA=1`, el instalador lo propone para abrir los PDF.
- Una actualización nunca cierra el programa: si está abierto no toca nada y termina con un error.
- Una empresa puede compilar su copia con inicio de sesión: pide la cuenta del trabajo (Entra ID) y
  comprueba al abrir que tiene acceso. Sin conexión se puede usar 15 días desde la última vez.
- Con inicio de sesión, los comentarios llevan el nombre de la cuenta. «Cerrar sesión» está en Ajustes.

## 0.8.4 (29 de diciembre de 2026)

- Los comentarios se escriben, se cambian de color, se responden y se borran en el propio panel de
  comentarios. Se guardan al pulsar fuera; Esc deja el texto como estaba.
- Al pulsar una nota o un resaltado en la página se abre su comentario en el panel. Las notas nuevas
  también se escriben ahí, y a los resaltados se les puede poner texto.
- Al pasar el ratón por un comentario de la lista salen los botones de responder y borrar.
- En formas y cuadros de texto, el cuadro de abajo a la izquierda queda para el grosor, el tamaño,
  el relleno y la opacidad.
- Los comentarios van firmados con el nombre completo de la persona en Windows o, si su cuenta no lo
  tiene, con el de usuario. Antes ponía «Local workspace».
- Exportar a Word reconoce las tablas de Word, las que solo tienen líneas entre filas y las columnas
  de Presto, con sus colores, bordes, fuentes y casillas.
- Exportar a Excel saca una sola hoja con las columnas alineadas, y los importes y fechas escritos a
  la española («1.234,56», «12,50 €») son números y fechas de verdad.
- Exportar a PowerPoint conserva la altura de las filas y ya no pisa unos textos con otros.
- Un plano se exporta como imagen de su página: antes se perdía el dibujo.
- Se quita la exportación a RTF: Word cubre lo mismo y sale mejor.
- El reconocimiento de texto (OCR) usa un motor nuevo, PP-OCRv6, que lee mucho mejor las tablas, los
  importes, los códigos y las páginas torcidas o fotografiadas. Funciona en el equipo, sin enviar nada
  fuera, y va dentro del programa.
- Ya no inventa palabras en las fotos.
- Al terminar, una ventana dice cuántas palabras ha leído y qué se puede hacer con ellas, con botones
  para copiar el texto y para buscar en el PDF.

## 0.8.3 (29 de diciembre de 2026)

- Al escribir o modificar un texto hay un botón de enlace, junto a negrita y cursiva. El enlace va
  sobre las palabras seleccionadas, o sobre todo el texto si no hay ninguna. Si ya tienen uno, el
  mismo botón lo cambia o lo quita.
- Al quitar encabezados, pies o marcas de agua sale la lista de los que hay, y se elige cuáles.
- Las páginas extraídas se abren en una pestaña nueva, sin guardar, y se elige si se quedan también
  en el original o se quitan de él.
- El panel de marcadores está siempre en la columna de iconos, también sin marcadores. Desde él se
  añaden, se renombran (F2) y se quitan.
- El tema claro, oscuro o del sistema cambia a la vez en todas las pestañas.
- Los campos de fecha nuevos de un formulario piden día/mes/año cuando el programa está en español.
- «Detectar campos» reconoce las casillas seguidas de un código (una letra o número en cada una)
  como un solo campo, en lugar de una casilla de verificación por cada una.
- Corregido el texto que dice cuántos campos se han encontrado.
- El color elegido en la barra de arriba se aplica a la nota que se está escribiendo, y al cambiar el
  de una nota ya puesta se ve en la página al momento, sin cerrarla.
- En la lista de comentarios, el dibujo de cada uno se lee sobre su color: salía siempre en naranja.

## 0.8.2 (29 de diciembre de 2026)

- Al validar una firma se comprueba si el certificado está revocado. Windows se lo pregunta por
  internet a quien lo emitió, y solo si reconoce a ese emisor. El PDF no sale del equipo.
- Si el emisor no responde, o no hay conexión, la firma sigue siendo válida y se avisa: «Revocación
  sin comprobar».
- Si el certificado se revocó antes de firmar, la firma no es válida. Si se revocó después, solo se
  da por buena cuando un sello de tiempo de confianza demuestra la fecha; si no, se avisa.
- En Ajustes se puede apagar la comprobación.
- Al abrir un PDF firmado ya no se visita ninguna dirección escrita en un certificado desconocido.
  Hasta ahora Windows podía hacerlo al buscar a su emisor. A cambio, una firma que no lleve dentro
  los certificados intermedios puede salir como de emisor no reconocido.
- Los detalles de una firma ocupan todo el ancho del panel, y siguen abiertos al validar de nuevo.

## 0.8.1 (29 de diciembre de 2026)

- En español los textos que seguían en inglés: tamaños de la marca de agua, posiciones y formatos de
  los números de página («Página 1 de 3»), botones de «Organizar páginas» y «Dividir», resultados
  de la comprobación de accesibilidad y lo que se corrige al guardar como PDF/A.
- Los sellos y la marca de agua de serie se escriben en español: APROBADO, REVISADO, COMPLETADO,
  DEFINITIVO, BORRADOR, CONFIDENCIAL, ANULADO y FIRMAR AQUÍ.
- Los campos nuevos de un formulario se llaman Texto1, Casilla1… en lugar de Text1, Check Box1.
- Los atajos usan los nombres del teclado español: Mayús, Intro, Más y Menos.
- «Apariencia y cuenta…» pasa a llamarse «Apariencia e idioma…»: aquí no hay cuentas.

## 0.8.0 (29 de diciembre de 2026)

- Las tablas con bordes se editan celda a celda. El texto se ajusta al ancho de su celda, sin
  invadir la de al lado, y sigue a la izquierda, centrado o a la derecha, como estaba.
- Si lo escrito no cabe en la altura de la celda, lo avisa en el panel. Las filas no crecen.
- Los párrafos de Word se cogen enteros aunque tengan símbolos como «€» o «ª». Antes se partían en
  esas líneas.
- Lo que se escribe al final de un párrafo de Word conserva su tamaño y su color.

## 0.7.4 (29 de diciembre de 2026)

- La pestaña activa toma el color del tema, claro u oscuro, como el resto del programa. La barra de
  arriba sigue siempre gris.

## 0.7.3 (29 de diciembre de 2026)

- El selector de fuente está también en la barra superior, junto al tamaño, al editar o añadir texto.
- Al editar una línea, los espacios que la fuente del PDF no sabe dibujar se ven en blanco y con su
  ancho, en lugar de un cuadradito o de palabras pegadas.

## 0.7.2 (29 de diciembre de 2026)

- El botón «+» de pestaña nueva queda alineado con el título y la x de las pestañas.

## 0.7.1 (29 de diciembre de 2026)

- Al editar un texto ya no cambia la fuente. Si al PDF le falta alguna letra, se toma de la misma
  fuente instalada en Windows. Antes se escribía todo en Noto Sans.
- En «Texto», nuevo selector «Fuente» con todas las fuentes instaladas en el equipo, también para el
  texto nuevo. La negrita y la cursiva se quedan en la misma fuente.
- Reconoce la fuente en los PDF de «Microsoft Print to PDF», que no dicen cómo se llama.
- Si la fuente del texto no está instalada, lo avisa en el panel.

## 0.7.0 (29 de diciembre de 2026)

- El programa arranca en la pantalla de Inicio, sin una hoja en blanco, y con la ventana maximizada.
  Las pestañas nuevas también empiezan en Inicio.
- La barra de Windows se une a la de menús y pestañas: siempre gris (#4A4B4C), con los botones de
  minimizar, maximizar y cerrar en naranja.
- Los PDF se abren con una página entera a la vista, sin desplazamiento, y la rueda del ratón pasa de
  página. Si un PDF indica cómo quiere abrirse, se respeta.
- Botones de vista en la columna derecha: una página, dos páginas, desplazamiento, página entera,
  ajustar al ancho y girar la página.
- Iconos nuevos, más simples: dibujos de línea de un solo grosor, sin rellenos ni detalles pequeños.
- El tema oscuro usa el gris de Grupo Kalam (#4A4B4C) de fondo.

## 0.6.2 (28 de diciembre de 2026)

- Pantalla de carga más cuadrada, ceñida al texto, con las esquinas más redondeadas y sin la línea.

## 0.6.1 (28 de diciembre de 2026)

- Todos los iconos en un solo color, el naranja de Grupo Kalam (#E86725).
- Botones, bordes y selecciones pasan del rojo y el azul a ese naranja. El rojo queda para errores,
  avisos y acciones que borran.
- Pantalla de carga nueva: fondo gris (#4A4B4C), esquinas redondeadas y textos en Century Gothic.

## 0.6.0 (28 de diciembre de 2026)

- Ventana de impresión propia, sin el diálogo de Windows: impresora, papel, bandeja, copias, doble
  cara, orientación, blanco y negro y vista previa de cada hoja con sus medidas.
- Los planos se imprimen a escala: tamaño real, ajustar o el porcentaje que se elija. Un A1 en A3
  sale justo al 50 %. Avisa si algo se va a cortar o cae en el margen al que no llega la impresora.
- «Cada página en el papel de su tamaño», para los PDF que mezclan A4 y A3.
- «Propiedades» abre la configuración del controlador de cada impresora instalada.
- Se imprime con líneas y letras, no con una imagen de cada página: los planos salen más nítidos.

## 0.5.0 (28 de diciembre de 2026)

- En los PDF hechos con «Microsoft Print to PDF», cada columna de una fila se edita por separado.
  Antes, al cambiar un importe se perdían las columnas.
- Los párrafos de esos PDF se editan enteros y se recolocan al escribir, y ya no se oculta lo que
  no cabía en la línea.
- Las palabras cortadas con guion al final de una línea se editan como palabras enteras.

## 0.4.1 (28 de diciembre de 2026)

- Mover o cambiar una imagen con la interfaz en español ya no impide guardar.

## 0.4.0 (28 de diciembre de 2026)

- Varios PDF en pestañas de una misma ventana, también los abiertos desde el Explorador.
- «Abrir recientes» en el menú Archivo.

## 0.3.2 (28 de diciembre de 2026)

- Abrir el programa dos veces ya no borra el programa de firma del primero.

## 0.3.1 (28 de diciembre de 2026)

- Al validar una firma se pregunta a Windows si confía en quien emitió el certificado.

## 0.3.0 (28 de diciembre de 2026)

- Firma con los certificados instalados en Windows.
- Logotipo de Grupo Kalam en los iconos y en la pantalla de carga.

## 0.2.0 (28 de diciembre de 2026)

- Interfaz en español, con selector de idioma, y reconocimiento de texto en español.
- Pantalla de carga.

## 0.1.0 (28 de diciembre de 2026)

- Primera versión: el editor de PDF de Puter como programa portable de Windows, sin conexión.
