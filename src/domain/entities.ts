/**
 * Tipos del dominio que usa el microservicio HPP para autenticar al cliente.
 *
 * Las credenciales de cliente (API Key) las emite `Back_FVL_Login`; este servicio solo las lee
 * para validarlas. Por eso aqui solo se declaran los alcances que este servicio exige.
 *
 * @author Jorge Vidal Orozco
 * @version 1.0.0
 */

/** Tipo de cliente que consume la API y por tanto el perfil de permisos que recibio al registrarse. */
export type TipoCliente = 'mobile' | 'web-bff' | 'web';

/**
 * Alcances de autorizacion que exige este servicio.
 *
 * Los valores son los mismos textos que `Back_FVL_Login` guarda en `dbo.api_key.permisos`: si se
 * cambia uno, hay que cambiarlo en los dos servicios. Un alcance de login (por ejemplo
 * `auth:login`) se descarta al leer la clave, porque este servicio no lo usa.
 */
export const PERMISOS = {
  hppSync: 'hpp:sync',
} as const;

/** Union de los alcances de autorizacion que existen en este servicio. */
export type Permiso = (typeof PERMISOS)[keyof typeof PERMISOS];

/** Credencial de cliente registrada contra la API. Solo se persiste el hash de la clave. */
export interface ApiKey {
  uuid: string;
  keyHash: string;
  nombre: string;
  tipoCliente: TipoCliente;
  permisos: Permiso[];
  revocado: boolean;
  fechaCreacion: Date;
  fechaModificacion: Date;
  ultimoUso: Date | null;
}
