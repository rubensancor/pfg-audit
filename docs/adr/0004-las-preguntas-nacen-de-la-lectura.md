# Las preguntas nacen de la lectura

Al cargar una memoria, la herramienta no propone ninguna pregunta. Solo las propone cuando el docente se las pide sobre un ámbito que ha señalado o desde un hilo. Las 10 preguntas que se generaban al cargar permitían preparar la defensa tirando de ellas sin leer la memoria, y daban preguntas vagas: es el mismo problema que el ADR 0002 quería evitar, que se colaba por otra puerta.

## Considered Options

- **Proponer automáticamente a medida que el docente lee** (al llegar a cada página): descartado, porque basta con recorrer la memoria hasta el final para tener otra vez el lote completo.
- **No proponer nunca**, y que el modelo solo ayude a formular: descartado, porque se pierde lo que el modelo detecta bien, como contradicciones entre capítulos o afirmaciones sin respaldo.
