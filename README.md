# AndesHome Agenda de Andenes

Prototipo académico para el centro de distribución de San Bernardo. Permite reservar un andén para entregar o retirar mercadería, registrar la llegada del camión, iniciar la atención y registrar su salida. La estimación de atraso considera la ocupación, los camiones en patio y el horario reservado.

El sitio usa datos ficticios y guarda los cambios en el navegador. Funciona de forma independiente del WMS. La ubicación de referencia es Duoc UC San Bernardo, Freire 857. El panel Trabajadores se abre con el usuario de demostración patio y la clave Andes2026. El acceso se valida en el navegador y sirve para probar el flujo.

## Ejecutar en tu equipo

Con Node.js instalado, abre una terminal en esta carpeta y ejecuta:

```sh
node dev.mjs
```

Abre http://127.0.0.1:3000. Usa Ctrl+C para detener el servidor.

## Subir a GitHub y desplegar en Vercel

1. Sube el contenido de esta carpeta a la raíz del repositorio de GitHub, incluido el archivo `.gitignore`.
2. En Vercel, crea un proyecto e importa ese repositorio.
3. Confirma que la raíz del proyecto sea la carpeta que contiene `vercel.json` y selecciona **Deploy**.

`vercel.json` configura `node build.mjs` y publica la salida de `dist/`. Para verificar la compilación antes de subir el código, ejecuta `node build.mjs` en esta carpeta.


