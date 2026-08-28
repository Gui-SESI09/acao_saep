import Fastify from 'fastify'
import { Pool } from 'pg'

const sql = new Pool({
    user: "postgres",
    password: "senai",
    host: "localhost",
    port: 5432,
    database: "acao_saep"
})

const servidor = Fastify();

servidor.post('/login', async (request, reply) => {
    const body = request.body;

    const resposta = await sql.query(
        'SELECT id, nome, email, perfil FROM usuario WHERE email = $1 AND senha_hash = $2', 
        [body.email, body.senha]
    );

    if (resposta.rows.length === 0) {
        return reply.status(401).send({ message: "Usuário ou senha inválidos!", login: false });
    }

    const usuario = resposta.rows[0];

    if (usuario.perfil !== 'almoxarife') {
        return reply.status(403).send({ message: "Acesso restrito aos operadores do almoxarifado!", login: false });
    }

    return reply.status(200).send({
        message: "Usuário logado com sucesso!",
        login: true,
        usuario: {
            id: usuario.id,
            nome: usuario.nome,
            perfil: usuario.perfil
        }
    });
});

servidor.get('/usuarios', async () => {
    const resposta = await sql.query('SELECT id, nome, email, perfil FROM usuario');
    return resposta.rows;
});

servidor.post('/usuarios', async (request, reply) => {
    const body = request.body;
    const perfil = body.perfil || 'comum';

    const resposta = await sql.query(
        'INSERT INTO usuario (nome, email, senha_hash, perfil) VALUES ($1, $2, $3, $4)', 
        [body.nome, body.email, body.senha, perfil]
    );
    
    return reply.status(201).send({ message: 'Usuário criado com sucesso!' });
});

servidor.put('/usuarios/:id', async (request, reply) => {
    const body = request.body;
    const id = request.params.id;

    const resposta = await sql.query(
        'UPDATE usuario SET nome = $1, senha_hash = $2, email = $3, perfil = $4 WHERE id = $5', 
        [body.nome, body.senha, body.email, body.perfil, id]
    );
    
    return reply.status(200).send({ message: `Usuário ${body.nome} alterado com sucesso!` });
});

servidor.delete('/usuarios/:id', async (request, reply) => {
    const id = request.params.id;
    const resposta = await sql.query('DELETE FROM usuario WHERE id = $1', [id]);
    return reply.status(200).send({ message: 'Usuário deletado com sucesso!' });
});

servidor.get('/produtos', async (request, reply) => {
    const { busca, ordenado } = request.query;

    let consulta = 'SELECT * FROM produto';
    const params = [];

    if (busca) {
        consulta += ' WHERE nome ILIKE $1 OR descricao ILIKE $1 OR caracteristicas ILIKE $1';
        params.push(`%${busca}%`);
    }

    if (ordenado === 'true') {
        consulta += ' ORDER BY nome ASC';
    } else {
        consulta += ' ORDER BY id ASC';
    }

    const resposta = await sql.query(consulta, params);
    return resposta.rows;
});

servidor.post('/produtos', async (request, reply) => {
    const body = request.body;

    const resposta = await sql.query(`
        INSERT INTO produto (nome, descricao, tamanho, peso, caracteristicas, quantidade, quantidade_min)
        VALUES ($1, $2, $3, $4, $5, $6, $7)`, [body.nome, body.descricao || '', body.tamanho, body.peso || 0, body.caracteristicas || '', body.quantidade || 0, body.quantidade_min !== undefined ? body.quantidade_min : 10]);

    return reply.status(201).send({ message: "Produto cadastrado com sucesso!" });
});

servidor.put('/produtos/:id', async (request, reply) => {
    const id = request.params.id;
    const body = request.body;

    const resposta = await sql.query(`
        UPDATE produto 
        SET nome = $1, descricao = $2, tamanho = $3, peso = $4, caracteristicas = $5, quantidade_min = $6
        WHERE id = $7
    `, [body.nome, body.descricao || '', body.tamanho, body.peso || 0, body.caracteristicas || '', body.quantidade_min || 10, id]);

    return reply.status(200).send({ message: "Produto atualizado com sucesso!" });
});

servidor.delete('/produtos/:id', async (request, reply) => {
    const id = request.params.id;
    const resposta = await sql.query('DELETE FROM produto WHERE id = $1', [id]);
    return reply.status(200).send({ message: "Produto removido com sucesso!" });
});

servidor.get('/movimentacoes', async () => {
    const resposta = await sql.query(`
        SELECT 
            m.id,
            m.tipo,
            m.quantidade,
            m.data_movimentacao,
            p.nome AS produto_nome,
            u.nome AS operador_nome
        FROM movimentacao m
        JOIN produto p ON m.produto_id = p.id
        JOIN usuario u ON m.usuario_id = u.id
        ORDER BY m.data_movimentacao DESC
    `);
    return resposta.rows;
});

servidor.post('/movimentacoes', async (request, reply) => {
    const body = request.body;

    const respostaProduto = await sql.query('SELECT * FROM produto WHERE id = $1', [body.produto_id]);
    const produto = respostaProduto.rows[0];

    let novaQuantidade = produto.quantidade;

    if (body.tipo === 'entrada') {
        novaQuantidade += body.quantidade;
    } else if (body.tipo === 'saida') {
        novaQuantidade -= body.quantidade;
    }

    const respostaUpdate = await sql.query('UPDATE produto SET quantidade = $1 WHERE id = $2', [novaQuantidade, body.produto_id]);
    const respostaInsert = await sql.query(
        'INSERT INTO movimentacao (tipo, quantidade, produto_id, usuario_id) VALUES ($1, $2, $3, $4)',
        [body.tipo, body.quantidade, body.produto_id, body.usuario_id]
    );

    let alertaEstoqueMinimo = false;
    if (body.tipo === 'saida' && novaQuantidade < produto.quantidade_min) {
        alertaEstoqueMinimo = true;
    }

    return reply.status(201).send({
        message: "Movimentação registrada com sucesso!",
        saldo_atualizado: novaQuantidade,
        alerta_estoque_minimo: alertaEstoqueMinimo,
        mensagem_alerta: alertaEstoqueMinimo 
            ? `ATENÇÃO: A quantidade em estoque (${novaQuantidade}) ficou abaixo do mínimo configurado (${produto.quantidade_min})!` 
            : null
    });
});

servidor.listen({ port: 3000 });