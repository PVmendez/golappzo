-- US-13 (#21), arreglo: los grupos que ya existían quedaban sin código hasta que alguien los
-- abría con la versión nueva, y desde otro celular no había forma de entrar. Esta migración
-- les da un código a todos los que no tienen (6 caracteres del alfabeto de shared/ids.ts).
UPDATE grupos SET codigo =
  substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', (abs(random()) % 31) + 1, 1) ||
  substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', (abs(random()) % 31) + 1, 1) ||
  substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', (abs(random()) % 31) + 1, 1) ||
  substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', (abs(random()) % 31) + 1, 1) ||
  substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', (abs(random()) % 31) + 1, 1) ||
  substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', (abs(random()) % 31) + 1, 1)
WHERE codigo IS NULL;
