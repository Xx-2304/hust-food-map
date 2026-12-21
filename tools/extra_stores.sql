-- Synthetic extensions to the small D3/GATE reference map. J is already a junction.
INSERT INTO campus_nodes (node,label,kind,x_m,y_m) VALUES
    ('D','Quầy D','STORE',0,108),
    ('E','Quầy E','STORE',144,-120),
    ('F','Quầy F','STORE',288,180),
    ('G','Quầy G','STORE',432,-72),
    ('H','Quầy H','STORE',504,144),
    ('I','Quầy I','STORE',0,-144),
    ('SHOP_J','Quầy J','STORE',396,0);

INSERT INTO paths (node_a,node_b,meters) VALUES
    ('D3','D',108), ('J','E',120), ('C','F',108), ('GATE','G',144),
    ('B','H',144), ('D3','I',144), ('K','SHOP_J',108), ('G','SHOP_J',81);

INSERT INTO stores (store,name,lanes,opens_local,closes_local,handoff_s,store_type,node) VALUES
    ('D','Trà Sân Gạch',1,'10:00','14:00',15,'Quầy đồ uống','D'),
    ('E','Phở Giờ Nghỉ',2,'10:00','14:00',25,'Quán ăn','E'),
    ('F','Cơm Nhà Bếp Nhỏ',3,'10:00','14:00',30,'Căng tin','F'),
    ('G','Cà Phê Hiên Xanh',2,'10:00','14:00',15,'Quầy đồ uống','G'),
    ('H','Mì Trộn Cuối Sân',2,'10:00','14:00',25,'Quán ăn','H'),
    ('I','Xôi Góc Thư Viện',1,'10:00','14:00',15,'Quầy ăn nhanh','I'),
    ('J','Bếp Chay Lá Non',2,'10:00','14:00',20,'Quán ăn','SHOP_J');

UPDATE stores SET opens_local='07:00', closes_local='18:00';
UPDATE stores SET lanes=2 WHERE store='B';

-- service_s includes the single handoff for a one-portion order.
INSERT INTO menu (item,store,name,price_vnd,required_vnd,service_s,category) VALUES
    ('D1','D','Trà tắc',12000,0,55,'Trà'),
    ('D2','D','Trà đào',20000,0,80,'Trà'),
    ('D3','D','Trà sữa trân châu',24000,0,95,'Trà sữa'),
    ('D4','D','Nước chanh',15000,0,60,'Nước ép'),
    ('E1','E','Phở bò tái',38000,0,190,'Phở'),
    ('E2','E','Phở gà',32000,0,155,'Phở'),
    ('E3','E','Bún mọc',30000,0,165,'Bún'),
    ('E4','E','Phở trộn',33000,2000,205,'Phở'),
    ('F1','F','Cơm gà',29000,0,150,'Cơm'),
    ('F2','F','Cơm cá kho',30000,2000,165,'Cơm'),
    ('F3','F','Cơm thịt rang',27000,0,130,'Cơm'),
    ('F4','F','Cơm đậu sốt',22000,0,120,'Cơm'),
    ('G1','G','Cà phê đen',15000,0,75,'Cà phê'),
    ('G2','G','Cà phê sữa',18000,0,90,'Cà phê'),
    ('G3','G','Bạc xỉu',22000,0,110,'Cà phê'),
    ('G4','G','Ca cao đá',24000,0,125,'Ca cao'),
    ('H1','H','Mì trộn gà',30000,0,180,'Mì'),
    ('H2','H','Mì trộn bò',33000,2000,210,'Mì'),
    ('H3','H','Miến gà',30000,0,160,'Miến'),
    ('H4','H','Mì trứng',22000,0,140,'Mì'),
    ('I1','I','Xôi trứng',15000,0,60,'Xôi'),
    ('I2','I','Xôi gà',22000,0,80,'Xôi'),
    ('I3','I','Xôi chả',18000,0,65,'Xôi'),
    ('I4','I','Bánh giò',14000,0,50,'Bánh giò'),
    ('J1','J','Cơm chay',25000,0,130,'Cơm'),
    ('J2','J','Bún nấm',28000,0,165,'Bún'),
    ('J3','J','Salad đậu hũ',25000,0,150,'Salad'),
    ('J4','J','Mì chay',26000,0,160,'Mì');
