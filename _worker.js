// _worker.js - Router principal. La logica de cada dominio vive en handlers/
import { initCORS, cors, err, getSession, tokenFromRequest, tokenFromCookie } from './handlers/lib.js';
import { handleLogin, handleLogout, handleChangePassword, handleMe, handleCambiarModo, verificarAccesoSite } from './handlers/auth/auth.js';
import { handleRoles, handleRol, handleUsers, handleUser, handleUserResetPassword, handleUsersMasivo } from './handlers/usuarios/usuarios.js';
import { handleProjects, handleProject, handleGrupos, handleGrupo } from './handlers/proyectos/proyectos.js';
import { handleBlocks, handleBlock, handleBlockHabilitar, handleQuestions, handleQuestion, handleCasos, handleCaso, handleBlocksMasivo, handleQuestionsMasivo, handleCasosMasivo } from './handlers/contenido/contenido.js';
import { handleAsignaciones, handleAsignacionDetalle, handleAsignacionDetalleVista, handleBloqueRespuestas } from './handlers/evaluaciones/evaluaciones.js';
import { handleDashboard, handleProgresoPorEstudiante, handleUsuariosPorProyecto } from './handlers/reportes/reportes.js';
import { handleOpciones, handleOpcion, handleOpcionesXRol, handleMisOpciones, handleAcciones, handleAccionesXRol, handleMisAcciones, handleRolesXProyecto, handleUsuariosXProyecto, rolPuedeVerRuta } from './handlers/seguridad/seguridad.js';
import { handleParametros } from './handlers/parametros/parametros.js';
import { handleSugerencias, handleSugerencia } from './handlers/sugerencias/sugerencias.js';
import { handleMonitorRespuestas, handleReiniciarRespuestas } from './handlers/respuestas/respuestas.js';

// ============================================================
// ROUTER
// ============================================================
const PUBLIC_PATHS = ['/api/auth/login'];

// ============================================================
// PAGE AUTH GUARD
// Antes de servir cualquier /views/*.html, valida contra seguridad_menu +
// seguridad_menu_x_rol (la misma fuente que arma el sidebar) si el rol de la
// sesión puede ver esa ruta. Una ruta que no corresponde a ninguna opción de
// menú (login, Panel Principal, actualizar contraseña) no está gestionada por
// este sistema de permisos y se sirve sin restricción.
// ============================================================
const ENFORCE_PAGE_AUTH = true;
const PAGINA_INICIO = '/views/main/main.html';

// Cabeceras de seguridad HTTP, agregadas a toda respuesta (paginas estaticas
// y API). No reemplazan controles de borde/CDN (eso ya lo cubre Cloudflare);
// son las que dependen de la aplicacion. 'unsafe-inline' en script-src queda
// porque varias pantallas de Gestion usan atributos onclick="..." (siempre
// con un id numerico o una clave interna, nunca texto libre del usuario) en
// vez de addEventListener; quitarlo implica refactorizar esas pantallas.
const CABECERAS_SEGURIDAD = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    'Content-Security-Policy': [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com",
        "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com",
        "img-src 'self' data:",
        "font-src 'self' data: https://fonts.gstatic.com",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; '),
};

function conCabecerasSeguridad(respuesta) {
    const headers = new Headers(respuesta.headers);
    for (const [nombre, valor] of Object.entries(CABECERAS_SEGURIDAD)) headers.set(nombre, valor);
    return new Response(respuesta.body, { status: respuesta.status, statusText: respuesta.statusText, headers });
}

export default {
    async fetch(request, env, ctx) {
        const respuesta = await manejarPeticion(request, env, ctx);
        return conCabecerasSeguridad(respuesta);
    },
};

async function manejarPeticion(request, env, ctx) {
    initCORS(env);
    const url = new URL(request.url);
    const path = url.pathname;

        if (request.method === 'OPTIONS') return cors();

        if (!path.startsWith('/api/')) {
            if (ENFORCE_PAGE_AUTH && path.startsWith('/views/') && path.endsWith('.html')) {
                const cookieToken = tokenFromCookie(request);
                if (!cookieToken) {
                    return Response.redirect(new URL('/', request.url).href, 302);
                }
                const pageSession = await getSession(env.SESSIONS, cookieToken);
                if (!pageSession) {
                    return new Response(null, {
                        status: 302,
                        headers: {
                            Location: new URL('/', request.url).href,
                            'Set-Cookie': 'session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0',
                        },
                    });
                }
                const permitido = await rolPuedeVerRuta(env, pageSession.rolId, path);
                if (!permitido) {
                    return Response.redirect(new URL(PAGINA_INICIO, request.url).href, 302);
                }
                const destinoSiSinAcceso = await verificarAccesoSite(env, pageSession, path);
                if (destinoSiSinAcceso) {
                    return Response.redirect(new URL(`${destinoSiSinAcceso}?sinAcceso=1`, request.url).href, 302);
                }
            }
            return env.ASSETS.fetch(request);
        }

        let session = null;
        let token = null;
        if (!PUBLIC_PATHS.includes(path)) {
            token = tokenFromRequest(request);
            if (!token) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
            session = await getSession(env.SESSIONS, token);
            if (!session) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        }

        try {
            if (path === '/api/auth/login')          return await handleLogin(request, env);
            if (path === '/api/auth/logout')         return await handleLogout(request, env, session, token);
            if (path === '/api/auth/change-password') return await handleChangePassword(request, env, session);
            if (path === '/api/auth/cambiar-modo')    return await handleCambiarModo(request, env, session, token);
            if (path === '/api/me')                  return await handleMe(request, env, session);
            if (path === '/api/roles')               return await handleRoles(request, env, session);
            if (path === '/api/users')               return await handleUsers(request, env, session);
            if (path === '/api/projects')            return await handleProjects(request, env, session);
            if (path === '/api/grupos')              return await handleGrupos(request, env, session);
            if (path === '/api/blocks')              return await handleBlocks(request, env, session);
            if (path === '/api/questions')           return await handleQuestions(request, env, session);
            if (path === '/api/dashboard')           return await handleDashboard(request, env, session);
            if (path === '/api/asignaciones')        return await handleAsignaciones(request, env, session);
            if (path === '/api/bloque-respuestas')   return await handleBloqueRespuestas(request, env, session);
            if (path === '/api/reportes/progreso-por-estudiante') return await handleProgresoPorEstudiante(request, env, session);
            if (path === '/api/reportes/usuarios-por-proyecto') return await handleUsuariosPorProyecto(request, env, session);
            if (path === '/api/opciones')            return await handleOpciones(request, env, session);
            if (path === '/api/opciones-x-rol')      return await handleOpcionesXRol(request, env, session);
            if (path === '/api/mis-opciones')        return await handleMisOpciones(request, env, session);
            if (path === '/api/acciones')            return await handleAcciones(request, env, session);
            if (path === '/api/acciones-x-rol')      return await handleAccionesXRol(request, env, session);
            if (path === '/api/mis-acciones')        return await handleMisAcciones(request, env, session);
            if (path === '/api/roles-x-proyecto')    return await handleRolesXProyecto(request, env, session);
            if (path === '/api/usuarios-x-proyecto') return await handleUsuariosXProyecto(request, env, session);
            if (path === '/api/casos')               return await handleCasos(request, env, session);
            if (path === '/api/parametros')          return await handleParametros(request, env, session);
            if (path === '/api/sugerencias')          return await handleSugerencias(request, env, session);
            if (path === '/api/monitor-respuestas')   return await handleMonitorRespuestas(request, env, session);
            if (path === '/api/respuestas/reiniciar')  return await handleReiniciarRespuestas(request, env, session);
            if (path === '/api/users/masivo')        return await handleUsersMasivo(request, env, session);
            if (path === '/api/blocks/masivo')        return await handleBlocksMasivo(request, env, session);
            if (path === '/api/questions/masivo')     return await handleQuestionsMasivo(request, env, session);
            if (path === '/api/casos/masivo')         return await handleCasosMasivo(request, env, session);

            const asignacionDetalleMatch = path.match(/^\/api\/asignaciones\/(\d+)$/);
            if (asignacionDetalleMatch) return await handleAsignacionDetalle(request, env, session, Number(asignacionDetalleMatch[1]));

            const asignacionDetalleVistaMatch = path.match(/^\/api\/asignaciones-vista\/(\d+)$/);
            if (asignacionDetalleVistaMatch) return await handleAsignacionDetalleVista(request, env, session, Number(asignacionDetalleVistaMatch[1]));

            const userResetMatch = path.match(/^\/api\/users\/(\d+)\/reset-password$/);
            if (userResetMatch) return await handleUserResetPassword(request, env, session, Number(userResetMatch[1]));

            const userMatch = path.match(/^\/api\/users\/(\d+)$/);
            if (userMatch) return await handleUser(request, env, session, Number(userMatch[1]));

            const rolMatch = path.match(/^\/api\/roles\/(\d+)$/);
            if (rolMatch) return await handleRol(request, env, session, Number(rolMatch[1]));

            const projectMatch = path.match(/^\/api\/projects\/(\d+)$/);
            if (projectMatch) return await handleProject(request, env, session, Number(projectMatch[1]));

            const grupoMatch = path.match(/^\/api\/grupos\/(\d+)$/);
            if (grupoMatch) return await handleGrupo(request, env, session, Number(grupoMatch[1]));

            const blockHabilitarMatch = path.match(/^\/api\/blocks\/(\d+)\/habilitar$/);
            if (blockHabilitarMatch) return await handleBlockHabilitar(request, env, session, Number(blockHabilitarMatch[1]));

            const blockMatch = path.match(/^\/api\/blocks\/(\d+)$/);
            if (blockMatch) return await handleBlock(request, env, session, Number(blockMatch[1]));

            const questionMatch = path.match(/^\/api\/questions\/(\d+)$/);
            if (questionMatch) return await handleQuestion(request, env, session, Number(questionMatch[1]));

            const opcionMatch = path.match(/^\/api\/opciones\/(\d+)$/);
            if (opcionMatch) return await handleOpcion(request, env, session, Number(opcionMatch[1]));

            const casoMatch = path.match(/^\/api\/casos\/(\d+)$/);
            if (casoMatch) return await handleCaso(request, env, session, Number(casoMatch[1]));

            const sugerenciaMatch = path.match(/^\/api\/sugerencias\/(\d+)$/);
            if (sugerenciaMatch) return await handleSugerencia(request, env, session, Number(sugerenciaMatch[1]));

            return err('Not Found', 404);
        } catch (e) {
            console.error(e);
            return err('Error interno del servidor', 500);
        }
}
