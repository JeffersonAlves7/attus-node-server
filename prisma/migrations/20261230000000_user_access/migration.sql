ALTER TABLE permission_groups ADD COLUMN role_code VARCHAR(24) NULL UNIQUE;
ALTER TABLE users ADD COLUMN scoped BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE user_sectors (
    user_ID INT NOT NULL,
    controller_ID INT NOT NULL,
    PRIMARY KEY (user_ID, controller_ID),
    INDEX user_sectors_controller_ID_idx (controller_ID),
    FOREIGN KEY (user_ID) REFERENCES users(ID) ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (controller_ID) REFERENCES controllers(ID) ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE user_stocks (
    user_ID INT NOT NULL,
    stock_ID INT NOT NULL,
    PRIMARY KEY (user_ID, stock_ID),
    INDEX user_stocks_stock_ID_idx (stock_ID),
    FOREIGN KEY (user_ID) REFERENCES users(ID) ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (stock_ID) REFERENCES stocks(ID) ON DELETE CASCADE ON UPDATE CASCADE
);

-- Grupo administrativo já reconhecido pelo PHP. Grupos legados mantêm sua matriz.
UPDATE permission_groups SET role_code = 'admin' WHERE ID = 1;
INSERT INTO permission_groups (name, role_code) VALUES
    ('Gerente', 'manager'), ('Vendedor', 'seller'), ('Logística/Estoque', 'logistics');

INSERT INTO controllers (name)
SELECT module.name FROM (
    SELECT 'Pedidos' AS name UNION ALL SELECT 'Impressão'
    UNION ALL SELECT 'Conferência' UNION ALL SELECT 'Expedição'
) module WHERE NOT EXISTS (SELECT 1 FROM controllers c WHERE c.name = module.name);

INSERT INTO permissions (group_ID, controller_ID, `read`, `write`, `edit`, `delete`)
SELECT g.ID, c.ID, 1,
    (g.role_code = 'seller' AND c.name = 'Pedidos')
        OR (g.role_code = 'logistics' AND c.name IN ('Impressão', 'Conferência', 'Expedição')),
    c.name = 'Pedidos',
    g.role_code = 'seller' AND c.name = 'Pedidos'
FROM permission_groups g CROSS JOIN controllers c
WHERE (g.role_code = 'manager' AND c.name IN ('Estoques', 'Produtos', 'Historico', 'Histórico', 'Relatorios', 'Embarques', 'Pedidos', 'Conferência', 'Expedição'))
   OR (g.role_code = 'seller' AND c.name IN ('Estoques', 'Produtos', 'Pedidos'))
   OR (g.role_code = 'logistics' AND c.name IN ('Estoques', 'Produtos', 'Embarques', 'Pedidos', 'Impressão', 'Conferência', 'Expedição'));
