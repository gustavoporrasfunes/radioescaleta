// js/services/dbService.js
import { collection, doc, setDoc, getDoc, getDocs, query, where, addDoc, deleteDoc, updateDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.4.0/firebase-firestore.js";
import { db } from "./firebaseConfig.js";

const SUPERADMIN_EMAIL = 'gustavo.porras.funes@gmail.com';

class DbService {

    // =============================
    // GESTIÓN DE USUARIOS
    // =============================

    /**
     * Se llama al iniciar sesión. Verifica si el usuario está invitado.
     * Si es el superadmin y no existe, lo crea automáticamente.
     * Si es cualquier otro y no existe, lanza un error de acceso denegado.
     * Retorna el perfil completo del usuario (con rol, centro, etc.)
     */
    async loginUser(user) {
        if (!db) return { ...user, role: 'alumno' }; // Modo demo

        const cleanEmail = (user.email || '').trim().toLowerCase();
        let q = query(collection(db, "users"), where("email", "==", cleanEmail));
        let snap = await getDocs(q);

        // Fallback por si en la base de datos se guardó con mayúsculas/minúsculas diferentes
        if (snap.empty && user.email && user.email !== cleanEmail) {
            q = query(collection(db, "users"), where("email", "==", user.email.trim()));
            snap = await getDocs(q);
        }

        // Si es el superadmin y no tiene perfil, lo creamos
        if (snap.empty && (user.email === SUPERADMIN_EMAIL || cleanEmail === SUPERADMIN_EMAIL.toLowerCase())) {
            const profileData = {
                uid: user.uid,
                email: cleanEmail,
                displayName: user.displayName || 'Superadmin',
                role: 'superadmin',
                centro: 'IES Machado',
                clase: null,
                createdAt: new Date().toISOString()
            };
            await setDoc(doc(db, "users", user.uid), profileData);
            return profileData;
        }

        // Si no existe en la BD y no es el superadmin: ACCESO DENEGADO
        if (snap.empty) {
            throw new Error('ACCESO_DENEGADO');
        }

        // Usuario encontrado: actualizar uid y displayName por si ha cambiado
        const userDoc = snap.docs[0];
        const existingData = userDoc.data();
        const oldUid = existingData.uid;
        const resolvedDisplayName = existingData.nameEditedByAdmin
            ? (existingData.displayName || user.displayName)
            : (user.displayName || existingData.displayName);

        await updateDoc(doc(db, "users", userDoc.id), {
            uid: user.uid,
            displayName: resolvedDisplayName,
            email: cleanEmail // Normalizar email
        });

        // Si el UID cambió (por migración a un nuevo proyecto de Firebase),
        // migramos automáticamente todos los programas que le pertenecían al nuevo UID
        if (oldUid && oldUid !== user.uid) {
            try {
                const oldProgQ = query(collection(db, "programs"), where("ownerId", "==", oldUid));
                const oldProgSnap = await getDocs(oldProgQ);
                for (const pDoc of oldProgSnap.docs) {
                    await updateDoc(doc(db, "programs", pDoc.id), { ownerId: user.uid });
                }
            } catch (err) {
                console.warn("Aviso migrando programas del usuario:", err);
            }
        }

        return { ...existingData, displayName: resolvedDisplayName, uid: user.uid, docId: userDoc.id };
    }

    async getUserProfile(uid) {
        if (!db) return null;
        try {
            const q = query(collection(db, "users"), where("uid", "==", uid));
            const snap = await getDocs(q);
            if (!snap.empty) return { docId: snap.docs[0].id, ...snap.docs[0].data() };
            return null;
        } catch (e) {
            console.error("Error obteniendo perfil:", e);
            return null;
        }
    }

    /**
     * Comprobar si un email está pre-autorizado / invitado en la plataforma
     */
    async isEmailInvited(email) {
        if (!db) return true; // Modo demo
        const cleanEmail = (email || '').trim().toLowerCase();
        if (cleanEmail === SUPERADMIN_EMAIL.toLowerCase()) return true;

        let q = query(collection(db, "users"), where("email", "==", cleanEmail));
        let snap = await getDocs(q);
        if (snap.empty && email && email.trim() !== cleanEmail) {
            q = query(collection(db, "users"), where("email", "==", email.trim()));
            snap = await getDocs(q);
        }
        return !snap.empty;
    }

    /**
     * Invitar a un docente (solo superadmin puede llamar esto)
     */
    async inviteDocente(email, displayName, centro) {
        if (!db) throw new Error("No hay conexión con la base de datos");
        const cleanEmail = email.trim().toLowerCase();
        // Comprobar si ya existe
        let q = query(collection(db, "users"), where("email", "==", cleanEmail));
        let snap = await getDocs(q);
        if (snap.empty && email.trim() !== cleanEmail) {
            q = query(collection(db, "users"), where("email", "==", email.trim()));
            snap = await getDocs(q);
        }
        if (!snap.empty) throw new Error("Este email ya tiene un perfil en el sistema.");

        const profile = {
            email: cleanEmail,
            displayName: displayName || cleanEmail,
            role: 'docente',
            centro,
            clase: null,
            uid: null, // Se rellenará al iniciar sesión por primera vez
            createdAt: new Date().toISOString()
        };
        await addDoc(collection(db, "users"), profile);
    }

    /**
     * Invitar a un alumno (un docente puede llamar esto para su mismo centro)
     */
    async inviteAlumno(email, displayName, centro, clase, invitedByUid = null) {
        if (!db) throw new Error("No hay conexión con la base de datos");
        const cleanEmail = email.trim().toLowerCase();
        let q = query(collection(db, "users"), where("email", "==", cleanEmail));
        let snap = await getDocs(q);
        if (snap.empty && email.trim() !== cleanEmail) {
            q = query(collection(db, "users"), where("email", "==", email.trim()));
            snap = await getDocs(q);
        }
        if (!snap.empty) throw new Error("Este email ya tiene un perfil en el sistema.");

        const profile = {
            email: cleanEmail,
            displayName: displayName || cleanEmail,
            role: 'alumno',
            centro,
            clase,
            uid: null,
            invitedBy: invitedByUid || null,
            createdAt: new Date().toISOString()
        };
        await addDoc(collection(db, "users"), profile);
    }

    /**
     * Actualizar los datos de un alumno (nombre, correo o clase) desde el Panel Docente
     */
    async updateAlumno(docId, { email, displayName, clase }) {
        if (!db) throw new Error("No hay conexión con la base de datos");
        if (!docId) throw new Error("Falta el identificador del alumno.");
        const cleanEmail = (email || '').trim().toLowerCase();
        if (!cleanEmail) throw new Error("El correo electrónico es obligatorio.");

        const qDup = query(collection(db, "users"), where("email", "==", cleanEmail));
        const dupSnap = await getDocs(qDup);
        const duplicate = dupSnap.docs.find(d => d.id !== docId);
        if (duplicate) {
            throw new Error(`Ya existe otro usuario registrado con el correo ${cleanEmail}.`);
        }

        const updates = {
            email: cleanEmail,
            displayName: (displayName || '').trim() || cleanEmail,
            clase: (clase || '').trim(),
            nameEditedByAdmin: true
        };
        await updateDoc(doc(db, "users", docId), updates);
        return updates;
    }

    /**
     * Obtener todos los docentes (solo superadmin)
     */
    async getDocentes() {
        if (!db) return [];
        const q = query(collection(db, "users"), where("role", "==", "docente"));
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ docId: d.id, ...d.data() }));
    }

    async getAllUsers() {
        if (!db) return [];
        const snap = await getDocs(collection(db, "users"));
        return snap.docs.map(d => ({ docId: d.id, ...d.data() }));
    }

    async migrateOldUsersToDocente() {
        if (!db) return 0;
        const snap = await getDocs(collection(db, "users"));
        let count = 0;
        const promises = [];
        snap.docs.forEach(d => {
            const data = d.data();
            if (!data.role || data.role === '') {
                promises.push(updateDoc(doc(db, "users", d.id), {
                    role: 'docente',
                    centro: data.centro || ''
                }));
                count++;
            }
        });
        await Promise.all(promises);
        return count;
    }

    async updateUserField(docId, fields) {
        if (!db) return;
        await updateDoc(doc(db, "users", docId), fields);
    }

    async getProgramsCountByUid(uid) {
        if (!db) return 0;
        if (!uid) return 0;
        const q = query(collection(db, "programs"), where("ownerId", "==", uid));
        const snap = await getDocs(q);
        return snap.size;
    }

    /**
     * Obtener alumnos de un centro (para docentes)
     */
    async getAlumnosByCentro(centro) {
        if (!db) return [];
        const q = query(collection(db, "users"),
            where("role", "==", "alumno"),
            where("centro", "==", centro)
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ docId: d.id, ...d.data() }));
    }

    /**
     * Obtener alumnos invitados disponibles para compartir programas en un selector
     */
    async getShareCandidates(currentUser, currentProfile = null) {
        if (!db) return [];
        const merged = new Map();
        try {
            if (currentProfile?.centro) {
                const byCentro = await this.getAlumnosByCentro(currentProfile.centro);
                byCentro.forEach(a => merged.set(a.docId || a.email, a));
            }
            if (currentUser?.uid) {
                const qInv = query(collection(db, "users"),
                    where("role", "==", "alumno"),
                    where("invitedBy", "==", currentUser.uid)
                );
                const snapInv = await getDocs(qInv);
                snapInv.docs.forEach(d => merged.set(d.id, { docId: d.id, ...d.data() }));
            }
            if (currentProfile?.role === 'superadmin' && merged.size === 0) {
                const all = await this.getAllUsers();
                all.filter(u => u.role === 'alumno').forEach(a => merged.set(a.docId || a.email, a));
            }
        } catch (err) {
            console.warn("Aviso cargando alumnos para compartir:", err);
        }

        const myUid = currentUser?.uid || '';
        const myEmail = (currentUser?.email || '').trim().toLowerCase();
        return Array.from(merged.values())
            .filter(a => a.uid !== myUid && (a.email || '').trim().toLowerCase() !== myEmail)
            .sort((a, b) => {
                const cA = (a.clase || 'Sin clase').toLowerCase();
                const cB = (b.clase || 'Sin clase').toLowerCase();
                if (cA !== cB) return cA.localeCompare(cB, 'es');
                return (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '', 'es');
            });
    }

    /**
     * Eliminar usuario (superadmin y docentes)
     */
    async deleteUser(docId) {
        if (!db) return;
        await deleteDoc(doc(db, "users", docId));
    }

    /**
     * Obtener programas de un alumno (para que el docente pueda verlos)
     */
    async getProgramsByOwnerUid(ownerUid) {
        if (!db) return [];
        const q = query(collection(db, "programs"), where("ownerId", "==", ownerUid));
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    }

    // =============================
    // GESTIÓN DE PROGRAMAS
    // =============================

    async saveProgram(programData) {
        if (!db) {
            const programs = JSON.parse(localStorage.getItem('demoPrograms') || '[]');
            if (!programData.id) programData.id = 'demo_' + Date.now();
            const index = programs.findIndex(p => p.id === programData.id);
            if (index >= 0) programs[index] = programData;
            else programs.push(programData);
            localStorage.setItem('demoPrograms', JSON.stringify(programs));
            return programData.id;
        }

        try {
            if (!programData.id) {
                const docRef = await addDoc(collection(db, "programs"), programData);
                programData.id = docRef.id;
                await setDoc(docRef, programData);
                return programData.id;
            } else {
                const docRef = doc(db, "programs", programData.id);
                await setDoc(docRef, programData, { merge: true });
                return programData.id;
            }
        } catch (error) {
            console.error("Error guardando programa: ", error);
            throw error;
        }
    }

    async getPrograms(userId) {
        if (!db) return JSON.parse(localStorage.getItem('demoPrograms') || '[]');
        try {
            const q1 = query(collection(db, "programs"), where("ownerId", "==", userId));
            const q2 = query(collection(db, "programs"), where(`collaborators.${userId}`, "in", ["editor", "lector", "comentador"]));
            const [snap1, snap2] = await Promise.all([getDocs(q1), getDocs(q2)]);
            const programsMap = new Map();
            snap1.forEach((doc) => programsMap.set(doc.id, { id: doc.id, ...doc.data() }));
            snap2.forEach((doc) => programsMap.set(doc.id, { id: doc.id, ...doc.data(), shared: true }));
            return Array.from(programsMap.values());
        } catch (error) {
            console.error("Error obteniendo programas: ", error);
            return [];
        }
    }

    async getProgramById(programId) {
        if (!db) {
            const programs = JSON.parse(localStorage.getItem('demoPrograms') || '[]');
            return programs.find(p => p.id === programId) || null;
        }
        try {
            const docRef = doc(db, "programs", programId);
            const docSnap = await getDoc(docRef);
            if (docSnap.exists()) return { id: docSnap.id, ...docSnap.data() };
            return null;
        } catch (error) {
            console.error("Error obteniendo programa por ID: ", error);
            return null;
        }
    }

    /**
     * Suscripción en tiempo real a los cambios de un programa (estilo Google Docs).
     * Devuelve una función `unsubscribe` para cancelar la escucha.
     */
    subscribeToProgram(programId, onChange, onError) {
        if (!programId || typeof onChange !== 'function') return () => {};

        if (!db) {
            const onStorage = (e) => {
                if (e.key !== 'demoPrograms') return;
                try {
                    const programs = JSON.parse(e.newValue || '[]');
                    const found = programs.find(p => p.id === programId) || null;
                    onChange(found, { hasPendingWrites: false, fromCache: false, exists: !!found });
                } catch (err) {
                    if (onError) onError(err);
                }
            };
            window.addEventListener('storage', onStorage);
            return () => window.removeEventListener('storage', onStorage);
        }

        const docRef = doc(db, "programs", programId);
        return onSnapshot(docRef, (docSnap) => {
            const meta = {
                hasPendingWrites: !!docSnap.metadata?.hasPendingWrites,
                fromCache: !!docSnap.metadata?.fromCache,
                exists: docSnap.exists()
            };
            if (docSnap.exists()) {
                onChange({ id: docSnap.id, ...docSnap.data() }, meta);
            } else {
                onChange(null, meta);
            }
        }, (error) => {
            console.error("Error en suscripción en tiempo real del programa:", error);
            if (onError) onError(error);
        });
    }

    async deleteProgram(programId) {
        if (!db) {
            let programs = JSON.parse(localStorage.getItem('demoPrograms') || '[]');
            programs = programs.filter(p => p.id !== programId);
            localStorage.setItem('demoPrograms', JSON.stringify(programs));
            return;
        }
        try {
            await deleteDoc(doc(db, "programs", programId));
        } catch (error) {
            console.error("Error borrando programa: ", error);
            throw error;
        }
    }

    async saveUser(user) {
        // Método legacy, mantenido por compatibilidad. Ahora usamos loginUser().
        if (!db) return;
        try {
            const q = query(collection(db, "users"), where("uid", "==", user.uid));
            const snap = await getDocs(q);
            if (!snap.empty) {
                await updateDoc(doc(db, "users", snap.docs[0].id), {
                    displayName: user.displayName || snap.docs[0].data().displayName
                });
            }
        } catch (e) {
            console.error("Error en saveUser: ", e);
        }
    }

    async getUserByEmail(email) {
        if (!db) return null;
        try {
            const q = query(collection(db, "users"), where("email", "==", email));
            const snap = await getDocs(q);
            if (!snap.empty) return snap.docs[0].data();
            return null;
        } catch (e) {
            return null;
        }
    }

    // =============================
    // LIBRERÍA DE SONIDOS
    // =============================

    async getSoundLibrary() {
        if (!db) return [];
        try {
            const snap = await getDocs(collection(db, "sounds"));
            return snap.docs.map(d => {
                const data = d.data();
                if (data.url && data.url.includes('res.cloudinary.com')) {
                    data.url = data.url.replace('res.cloudinary.com', 'res-1.cloudinary.com');
                }
                return { docId: d.id, ...data };
            });
        } catch (e) {
            console.error("Error obteniendo librería de sonidos:", e);
            return [];
        }
    }

    async addSound(soundData) {
        // soundData: { title, url, category, icon, order }
        if (!db) return null;
        try {
            const ref = await addDoc(collection(db, "sounds"), {
                ...soundData,
                createdAt: new Date().toISOString()
            });
            return ref.id;
        } catch (e) {
            console.error("Error añadiendo sonido:", e);
            throw e;
        }
    }

    async updateSound(docId, fields) {
        if (!db) return;
        try {
            await updateDoc(doc(db, "sounds", docId), fields);
        } catch (e) {
            console.error("Error actualizando sonido:", e);
            throw e;
        }
    }

    async deleteSound(docId) {
        if (!db) return;
        try {
            await deleteDoc(doc(db, "sounds", docId));
        } catch (e) {
            console.error("Error borrando sonido:", e);
            throw e;
        }
    }

    async initDefaultSounds(defaultLibrary, force = false) {
        // Seeds Firestore with the local defaults
        if (!db) return;
        const existing = await this.getSoundLibrary();
        if (existing.length > 0 && !force) return; // already seeded
        
        if (force) {
            // Eliminar todos los existentes
            for (const s of existing) {
                await this.deleteSound(s.docId);
            }
        }

        let order = 0;
        for (const [category, items] of Object.entries(defaultLibrary)) {
            for (const item of items) {
                await this.addSound({
                    title: item.title,
                    url: item.url,
                    category,
                    icon: item.icon || categoryDefaultIcon(category),
                    order: order++
                });
            }
        }
    }
}

function categoryDefaultIcon(cat) {
    const icons = { sintonias: 'fa-music', efectos: 'fa-burst', musica: 'fa-headphones' };
    return icons[cat] || 'fa-music';
}

export const dbService = new DbService();
