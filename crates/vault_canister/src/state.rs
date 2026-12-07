use kinic_sqlite_compat::Connection;
use vault_types::{Error, Result};
pub struct State;
#[cfg(not(target_arch = "wasm32"))]
thread_local! {static DB:std::cell::RefCell<Connection>=std::cell::RefCell::new(Connection::open_in_memory().unwrap());}
#[cfg(all(test, not(target_arch = "wasm32")))]
pub fn reset_for_test() -> Result<()> {
    DB.with(|db| {
        *db.borrow_mut() = Connection::open_in_memory().unwrap();
    });
    initialize()
}
#[cfg(target_arch = "wasm32")]
thread_local! {
 static MEMORY:std::cell::RefCell<ic_sqlite_vfs::WideMemoryManager<ic_sqlite_vfs::DefaultMemoryImpl>>=std::cell::RefCell::new(kinic_sqlite_compat::open_wide_memory_manager(ic_sqlite_vfs::DefaultMemoryImpl::default()).expect("Vault memory manager"));
 static DB:std::cell::Cell<Option<ic_sqlite_vfs::DbHandle>>=const{std::cell::Cell::new(None)};
}
pub fn initialize() -> Result<()> {
    #[cfg(target_arch = "wasm32")]
    DB.with(|db| {
        let handle = MEMORY
            .with(|m| {
                ic_sqlite_vfs::DbHandle::init(m.borrow().get(ic_sqlite_vfs::WideMemoryId::new(0)))
            })
            .map_err(|_| Error::Storage)?;
        db.set(Some(handle));
        Ok::<_, Error>(())
    })?;
    transaction(|db| {
        crate::schema::initialize_vault_schema(db)?;
        Ok(())
    })?;
    State.vault_start_generation()
}

pub fn read<T>(f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        DB.with(|db| f(&db.borrow()))
    }
    #[cfg(target_arch = "wasm32")]
    {
        DB.with(|db| {
            db.get()
                .ok_or(Error::Storage)?
                .query(|db| Ok(f(db)))
                .map_err(|_| Error::Storage)?
        })
    }
}

pub fn transaction<T>(f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        DB.with(|db| {
            let mut db = db.borrow_mut();
            let tx = db.transaction().map_err(|_| Error::Storage)?;
            let value = f(&tx)?;
            tx.commit().map_err(|_| Error::Storage)?;
            Ok(value)
        })
    }
    #[cfg(target_arch = "wasm32")]
    {
        DB.with(|db| {
            let mut error = None;
            db.get()
                .ok_or(Error::Storage)?
                .update(|db| {
                    f(db).map_err(|e| {
                        error = Some(e);
                        ic_sqlite_vfs::DbError::Sqlite(1, "Vault transaction aborted".into())
                    })
                })
                .map_err(|_| error.unwrap_or(Error::Storage))
        })
    }
}
