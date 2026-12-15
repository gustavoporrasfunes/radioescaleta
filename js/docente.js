// js/docente.js
import { authService } from './services/authService.js?v=2';
import { setupUserProfile } from './utils/profileUI.js?v=12';
import { dbService } from './services/dbService.js?v=10';

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

document.addEventListener('DOMContentLoaded', () => {
    const userName = document.getElementById('userName');
    const centroNombre = document.getElementById('centroNombre');
    const alumnosList = document.getElementById('alumnosList');
    const btnInviteAlumno = document.getElementById('btnInviteAlumno');

    let docenteProfile = null;
    let currentUserUid = null;

    authService.onAuthStateChanged(async (user) => {
        if (!user) {
            window.location.href = 'index.html';
            return;
        }
        currentUserUid = user.uid;

        // Verificar que sea docente o superadmin
        const profile = await dbService.getUserProfile(user.uid);
        setupUserProfile(user, profile);
        if (!profile || (profile.role !== 'docente' && profile.role !== 'superadmin')) {
            Swal.fire('Acceso denegado', 'Esta página es solo para Docentes.', 'error')
                .then(() => window.location.href = 'index.html');
            return;
        }

        docenteProfile = profile;
        if (userName) userName.textContent = profile.displayName || user.email;
        centroNombre.textContent = profile.centro || 'Sin centro asignado';

        loadAlumnos();
    });

    btnInviteAlumno.addEventListener('click', async () => {
        if (!docenteProfile) return;

        const email = document.getElementById('alumnoEmail').value.trim();
        const nombre = document.getElementById('alumnoNombre').value.trim();
        const clase = document.getElementById('alumnoClase').value.trim();

        if (!email || !clase) {
            Swal.fire('Faltan datos', 'El email y la clase son obligatorios.', 'warning');
            return;
        }

        const orig = btnInviteAlumno.innerHTML;
        btnInviteAlumno.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        btnInviteAlumno.disabled = true;

        try {
            await dbService.inviteAlumno(email, nombre, docenteProfile.centro, clase, currentUserUid);
            Swal.fire({toast: true, position: 'bottom', icon: 'success', title: `Alumno invitado: ${email}`, showConfirmButton: false, timer: 3000});
            document.getElementById('alumnoEmail').value = '';
            document.getElementById('alumnoNombre').value = '';
            document.getElementById('alumnoClase').value = '';
            loadAlumnos();
        } catch (err) {
            Swal.fire('Error', err.message, 'error');
        } finally {
            btnInviteAlumno.innerHTML = orig;
            btnInviteAlumno.disabled = false;
        }
    });

    async function loadAlumnos() {
        if (!docenteProfile) return;
        alumnosList.innerHTML = '<li style="padding:10px; color:#888;"><i class="fa-solid fa-spinner fa-spin"></i> Cargando...</li>';
        const alumnos = await dbService.getAlumnosByCentro(docenteProfile.centro);

        if (alumnos.length === 0) {
            alumnosList.innerHTML = '<li style="padding:12px; color:#888;">No hay alumnos en este centro todavía.</li>';
            return;
        }

        // Agrupar por clase
        const byClase = {};
        alumnos.forEach(a => {
            const k = a.clase || 'Sin clase';
            if (!byClase[k]) byClase[k] = [];
            byClase[k].push(a);
        });

        alumnosList.innerHTML = '';

        Object.entries(byClase).sort().forEach(([clase, alumnos]) => {
            // Cabecera de clase
            const claseLi = document.createElement('li');
            claseLi.style.padding = '8px 16px';
            claseLi.style.fontSize = '13px';
            claseLi.style.fontWeight = 'bold';
            claseLi.style.color = '#555';
            claseLi.style.background = '#f5f5f5';
            claseLi.style.borderRadius = '8px';
            claseLi.style.marginBottom = '6px';
            claseLi.innerHTML = `<i class="fa-solid fa-layer-group"></i> ${clase}`;
            alumnosList.appendChild(claseLi);

            alumnos.forEach(alumno => {
                const hasLoggedIn = !!alumno.uid;
                const li = document.createElement('li');
                li.className = 'alumno-item';

                li.innerHTML = `
                    <div class="alumno-header">
                        <i class="fa-solid fa-user-graduate" style="color: #1565c0; font-size: 20px;"></i>
                        <div class="alumno-info">
                            <div class="name">${escapeHtml(alumno.displayName || alumno.email)}</div>
                            <div class="detail">${escapeHtml(alumno.email)} · <span class="badge badge-clase">${escapeHtml(alumno.clase || 'Sin clase')}</span>
                                ${!hasLoggedIn ? ' <span class="badge badge-no-login" title="Aún no ha iniciado sesión">Pendiente</span>' : ''}
                            </div>
                        </div>
                        <button type="button" class="btn-edit-alumno" title="Editar datos del alumno">
                            <i class="fa-solid fa-pen"></i> Editar
                        </button>
                        <i class="fa-solid fa-chevron-down toggle-icon" style="color:#888;"></i>
                    </div>
                    <div class="alumno-programs">
                        <div class="loading-programs" style="color:#888; font-size:13px;"><i class="fa-solid fa-spinner fa-spin"></i> Cargando programas...</div>
                    </div>
                `;

                alumnosList.appendChild(li);

                const editBtn = li.querySelector('.btn-edit-alumno');
                editBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const { value: formValues } = await Swal.fire({
                        title: '<i class="fa-solid fa-user-pen" style="color:#0284c7;"></i> Editar datos del alumno',
                        html: `
                            <div style="text-align:left; display:flex; flex-direction:column; gap:10px; padding-top:6px;">
                                <div>
                                    <label style="font-size:12px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Nombre y apellidos:</label>
                                    <input id="editAlumnoNombre" type="text" class="swal2-input" value="${escapeHtml(alumno.displayName || '')}" placeholder="Nombre del alumno/a" style="margin:0; width:100%; box-sizing:border-box; font-size:14px;">
                                </div>
                                <div>
                                    <label style="font-size:12px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Correo electrónico:</label>
                                    <input id="editAlumnoEmail" type="email" class="swal2-input" value="${escapeHtml(alumno.email || '')}" placeholder="correo@ejemplo.com" style="margin:0; width:100%; box-sizing:border-box; font-size:14px;">
                                    ${hasLoggedIn ? '<small style="color:#b45309; font-size:11px; display:block; margin-top:4px;"><i class="fa-solid fa-circle-info"></i> Este alumno ya inició sesión anteriormente: si corriges su correo tendrá que volver a entrar con el correo nuevo.</small>' : ''}
                                </div>
                                <div>
                                    <label style="font-size:12px; font-weight:700; color:#475569; display:block; margin-bottom:4px;">Clase / Grupo:</label>
                                    <input id="editAlumnoClase" type="text" class="swal2-input" value="${escapeHtml(alumno.clase || '')}" placeholder="Ej: 3º ESO B" style="margin:0; width:100%; box-sizing:border-box; font-size:14px;">
                                </div>
                            </div>
                        `,
                        focusConfirm: false,
                        showCancelButton: true,
                        confirmButtonText: 'Guardar cambios',
                        cancelButtonText: 'Cancelar',
                        confirmButtonColor: '#0284c7',
                        preConfirm: () => {
                            const displayName = document.getElementById('editAlumnoNombre').value.trim();
                            const email = document.getElementById('editAlumnoEmail').value.trim();
                            const clase = document.getElementById('editAlumnoClase').value.trim();
                            if (!email || !clase) {
                                Swal.showValidationMessage('El correo electrónico y la clase son obligatorios.');
                                return false;
                            }
                            return { displayName, email, clase };
                        }
                    });

                    if (formValues) {
                        try {
                            await dbService.updateAlumno(alumno.docId, formValues);
                            Swal.fire({ toast: true, position: 'bottom', icon: 'success', title: 'Datos del alumno actualizados', showConfirmButton: false, timer: 2500 });
                            loadAlumnos();
                        } catch (err) {
                            Swal.fire('Error', err.message || 'No se pudieron actualizar los datos.', 'error');
                        }
                    }
                });

                // Toggle para desplegar programas
                const header = li.querySelector('.alumno-header');
                const programsDiv = li.querySelector('.alumno-programs');
                const chevron = li.querySelector('.toggle-icon');
                let loaded = false;

                header.addEventListener('click', async () => {
                    const isOpen = programsDiv.classList.toggle('open');
                    chevron.style.transform = isOpen ? 'rotate(180deg)' : '';

                    if (isOpen && !loaded && hasLoggedIn) {
                        loaded = true;
                        try {
                            const programs = await dbService.getProgramsByOwnerUid(alumno.uid);
                            const loadingDiv = programsDiv.querySelector('.loading-programs');
                            if (programs.length === 0) {
                                loadingDiv.innerHTML = '<span style="color:#aaa; font-size:13px;">Este alumno aún no ha creado ningún programa.</span>';
                                return;
                            }
                            loadingDiv.remove();
                            programs.forEach(prog => {
                                try {
                                    sessionStorage.setItem(`prog_${prog.id}`, JSON.stringify(prog));
                                    localStorage.setItem(`prog_${prog.id}`, JSON.stringify(prog));
                                } catch (_) {}
                                const date = new Date(prog.createdAt).toLocaleDateString();
                                const progDiv = document.createElement('div');
                                progDiv.className = 'program-item';
                                progDiv.innerHTML = `
                                    <i class="fa-solid fa-file-audio" style="color: #1565c0;"></i>
                                    <span class="prog-title"><b>${prog.title}</b> <small style="color:#aaa;">${date}</small></span>
                                    <a href="editor.html?id=${prog.id}&readonly=1" class="btn btn-secondary" style="padding: 5px 12px; font-size: 13px;" title="Ver en modo lectura">
                                        <i class="fa-solid fa-eye"></i> Revisar
                                    </a>
                                `;
                                programsDiv.appendChild(progDiv);
                            });
                        } catch (err) {
                            programsDiv.innerHTML = `<span style="color:red; font-size:13px;">Error cargando programas: ${err.message}</span>`;
                        }
                    } else if (isOpen && !hasLoggedIn) {
                        programsDiv.querySelector('.loading-programs').innerHTML =
                            '<span style="color:#ff9800; font-size:13px;"><i class="fa-solid fa-clock"></i> El alumno aún no ha iniciado sesión por primera vez.</span>';
                        loaded = true;
                    }
                });

                // Botón eliminar alumno
                const delBtn = document.createElement('button');
                delBtn.className = 'btn btn-secondary';
                delBtn.style.cssText = 'background:#f44336; padding: 5px 10px; margin-top:8px;';
                delBtn.innerHTML = '<i class="fa-solid fa-trash"></i> Eliminar alumno';
                delBtn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const result = await Swal.fire({
                        title: '¿Eliminar alumno?',
                        text: 'Sus programas no se borran, solo el acceso a la beta.',
                        icon: 'warning',
                        showCancelButton: true,
                        confirmButtonColor: '#f44336',
                        confirmButtonText: 'Sí, eliminar'
                    });
                    if (result.isConfirmed) {
                        await dbService.deleteUser(alumno.docId);
                        Swal.fire({toast: true, position:'bottom', icon:'success', title:'Alumno eliminado', showConfirmButton:false, timer:2500});
                        loadAlumnos();
                    }
                });
                li.querySelector('.alumno-programs').appendChild(delBtn);
            });
        });
    }
});
