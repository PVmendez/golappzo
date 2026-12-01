-- US-14 (#25): tu jugador es uno solo para todos los grupos.
-- La cuenta guarda su nombre de jugador (como te dicen en la cancha). NULL hasta que la persona
-- lo confirma en /yo/nombre. Al entrar a un grupo con sesión, el Worker lo compara (normalizado)
-- con los habituales sin vínculo y crea el vínculo solo si hay uno.
ALTER TABLE usuarios ADD COLUMN nombre_jugador TEXT;
