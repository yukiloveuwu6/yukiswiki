# Yuki's Wiki

Archivo independiente de cálculos de powerscaling. El sitio público se construye en GitHub Actions y se sirve con GitHub Pages.

El editor visual y su modo de código wiki están en el sitio. Los borradores e imágenes aún no publicados se guardan en el navegador. Para publicar, el editor prepara un archivo JSON y abre GitHub, donde la cuenta propietaria confirma el commit. Los artículos publicados se versionan individualmente en entries. La apariencia se publica mediante config.json.

Comprobación local del sitio: npm run build, con Node.js 22 o posterior. El resultado está en dist. No hay dependencias de instalación para el build. El renderizador matemático KaTeX se distribuye bajo la licencia de KaTeX-LICENSE.txt.
