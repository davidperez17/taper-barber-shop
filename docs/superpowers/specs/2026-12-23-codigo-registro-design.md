# Código de recepción para crear cuenta

**Por qué:** el registro no comprobaba nada y se crearon cuentas en serie con teléfonos distintos para sacar premios de la ruleta. El negocio no quiere pagar por mensaje.

**Qué hace**
- Crear cuenta desde la app pide un código de 6 dígitos que genera el personal en "Cliente nuevo". Un uso, 30 minutos, queda anotado quién lo generó.
- El personal puede seguir registrando al cliente directamente, sin código.
- Un intento con código inválido no revela si el teléfono ya tiene cuenta. Un teléfono repetido no gasta el código.
- Límite: 10 intentos fallidos cada 10 minutos por conexión.
- Canjear premios de la ruleta pide una compra pagada anterior.

**Qué no hace:** no prueba que el teléfono sea del cliente. El personal llama al número antes de dar el código.

**Opciones consideradas**
- SMS o WhatsApp automático: prueban el número, pero cuestan por mensaje. Descartado.
- Cuenta "sin activar" hasta escribir un código: las cuentas falsas se seguirían creando y girar ya exige compra. Descartado.
- Código obligatorio para crear la cuenta: **elegido**. Costo: nadie nuevo se registra desde casa.

**Publicar:** aplicar 0054, desplegar, probar un registro, aplicar 0055.
